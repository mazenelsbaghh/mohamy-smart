using Microsoft.EntityFrameworkCore;
using Lawyer.Application.Dtos.Workflows;
using Lawyer.Application.IServices;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Microsoft.Extensions.Logging;
using System.Net;
using System.Text.Json;

namespace Lawyer.Application.Services.SmartAnalysis
{
    public class DraftAutoSaveService : IDraftAutoSaveService
    {
        private readonly IUnitOfWork _unitOfWork;
        private readonly ILogger<DraftAutoSaveService> _logger;
        private readonly ICaseAccessValidator _caseAccessValidator;

        private static readonly JsonSerializerOptions CamelCaseOptions = Common.JsonOptions.Serialize;

        public DraftAutoSaveService(
            IUnitOfWork unitOfWork,
            ILogger<DraftAutoSaveService> logger,
            ICaseAccessValidator caseAccessValidator)
        {
            _unitOfWork = unitOfWork;
            _logger = logger;
            _caseAccessValidator = caseAccessValidator;
        }

        public async Task<Result<object>> SaveDraftAsync(Guid caseId, int stepNumber, SaveWorkflowDraftRequest request, string lawyerId, CancellationToken ct)
        {
            try
            {
                var accessResult = await _caseAccessValidator.ValidateAsync(caseId, lawyerId, false, ct);
                if (!accessResult.Succeeded)
                    return Result<object>.Error(accessResult.StatusCode, accessResult.Message);

                if (stepNumber != 5)
                {
                    _logger.LogDebug("SaveDraftAsync: step {Step} data is persisted via dedicated tables/AiJob results; skipping.", stepNumber);
                    return Result<object>.Success(new { stepNumber, saved = true, lastSavedAt = DateTime.UtcNow.ToString("O") });
                }

                // Serialize the read/compare/write so two approvals cannot create two copies of the same edit.
                await using var tx = await _unitOfWork.BeginSerializableTransactionAsync(ct);
                var draftJob = await _unitOfWork.Repository<Core.Models.AiJob>().AsQueryable()
                    .Where(x => x.CaseId == caseId && x.StepType == Core.Enum.AiStepType.DefenseMemoDraft)
                    .OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).FirstOrDefaultAsync(ct);

                var now = DateTime.UtcNow;

                var payloadEl = request.Payload is System.Text.Json.JsonElement e ? e : default(System.Text.Json.JsonElement?);
                string memoHtml;
                bool isApproved = false;

                if (payloadEl is System.Text.Json.JsonElement je)
                {
                    if (je.ValueKind == System.Text.Json.JsonValueKind.Object)
                    {
                        memoHtml = je.TryGetProperty("memoHtml", out var htmlProp) && htmlProp.ValueKind == System.Text.Json.JsonValueKind.String
                            ? htmlProp.GetString() ?? string.Empty
                            : string.Empty;
                        isApproved = je.TryGetProperty("isApproved", out var approvedProp) && approvedProp.GetBoolean();
                    }
                    else if (je.ValueKind == System.Text.Json.JsonValueKind.String)
                    {
                        memoHtml = je.GetString() ?? string.Empty;
                    }
                    else
                    {
                        memoHtml = je.GetRawText();
                    }
                }
                else
                {
                    memoHtml = request.Payload is string s ? s : System.Text.Json.JsonSerializer.Serialize(request.Payload, new System.Text.Json.JsonSerializerOptions { PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase });
                }

                if (draftJob?.Status is Core.Enum.AiJobStatus.Queued or Core.Enum.AiJobStatus.Processing)
                    return Result<object>.Error(HttpStatusCode.Conflict, "انتظر اكتمال تجهيز المذكرة ثم أعد الحفظ.");

                string? appliedReview = isApproved && payloadEl is JsonElement approval &&
                    approval.TryGetProperty("appliedReview", out var marker) && marker.ValueKind == JsonValueKind.String
                    && marker.GetString()?.Length <= 128 ? marker.GetString() : null;
                var requestedApproval = isApproved;
                DateTime? approvedAt = null;
                if (!string.IsNullOrEmpty(draftJob?.ResultJson))
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(draftJob.ResultJson);
                        var value = doc.RootElement;
                        if (!requestedApproval && value.ValueKind == JsonValueKind.Object &&
                            value.TryGetProperty("appliedReview", out var prior) && prior.ValueKind == JsonValueKind.String)
                            appliedReview = prior.GetString();
                        if (value.ValueKind == JsonValueKind.Object &&
                            value.TryGetProperty("isApproved", out var approved) && approved.ValueKind == JsonValueKind.True &&
                            value.TryGetProperty("memoHtml", out var content) && content.ValueKind == JsonValueKind.String &&
                            content.GetString() == memoHtml)
                        {
                            approvedAt = value.TryGetProperty("approvedAt", out var stamp) && stamp.ValueKind == JsonValueKind.String &&
                                stamp.TryGetDateTime(out var date) ? date : draftJob.CompletedAt ?? draftJob.CreatedAt;
                        }
                    }
                    catch (JsonException) { /* Older drafts can contain unwrapped HTML. */ }
                }
                if (requestedApproval && approvedAt == null)
                {
                    if (string.IsNullOrWhiteSpace(memoHtml))
                        return Result<object>.Error(HttpStatusCode.BadRequest, "المذكرة فارغة.");
                    var caseEntity = await _unitOfWork.Repository<Core.Models.Case>().FirstOrDefaultAsync(x => x.Id == caseId, ct);
                    if (caseEntity == null) return Result<object>.Error(HttpStatusCode.NotFound, "القضية غير موجودة.");
                    var outputs = payloadEl is JsonElement el && el.TryGetProperty("outputs", out var submitted) && submitted.ValueKind == JsonValueKind.Object
                        ? JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(submitted.GetRawText())! : new Dictionary<string, JsonElement>();
                    outputs["5"] = JsonSerializer.SerializeToElement(memoHtml);
                    outputs["approvedAt"] = JsonSerializer.SerializeToElement(now);
                    await _unitOfWork.Repository<Core.Models.WorkflowSnapshot>().AddAsync(new Core.Models.WorkflowSnapshot
                    {
                        CaseId = caseId, LawyerId = caseEntity.LawyerId.ToString(), WorkflowType = "defense-memo",
                        CurrentStep = 5, Label = "نسخة معتمدة", CreatedAt = now, OutputsJson = JsonSerializer.Serialize(outputs)
                    });
                    approvedAt = now;
                }
                isApproved = approvedAt.HasValue;
                var payloadJson = JsonSerializer.Serialize(new { memoHtml, isApproved, approvedAt, appliedReview }, CamelCaseOptions);

                if (draftJob == null)
                {
                    draftJob = new Core.Models.AiJob
                    {
                        CaseId = caseId,
                        StepType = Core.Enum.AiStepType.DefenseMemoDraft,
                        ResultJson = payloadJson,
                        Status = Core.Enum.AiJobStatus.Completed,
                        CreatedAt = now,
                        StartedAt = now,
                        CompletedAt = now
                    };
                    await _unitOfWork.Repository<Core.Models.AiJob>().AddAsync(draftJob);

                    _logger.LogInformation("Saved DefenseMemoDraft (auto-save) for Case ID: {CaseId}", caseId);
                }
                else
                {
                    draftJob.ResultJson = payloadJson;
                    draftJob.CompletedAt = now;
                    await _unitOfWork.Repository<Core.Models.AiJob>().Update(draftJob);
                }

                await _unitOfWork.SaveChangesAsync(ct);
                if (tx != null) await tx.CommitAsync(ct);

                return Result<object>.Success(new { stepNumber, saved = true, lastSavedAt = (requestedApproval ? approvedAt ?? now : now).ToString("O") });
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error saving SmartAnalysis draft for Case {CaseId}", caseId);
                return Result<object>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء حفظ المسودة");
            }
        }
    }
}
