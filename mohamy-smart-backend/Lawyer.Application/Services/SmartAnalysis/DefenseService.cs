using Hangfire;
using Lawyer.Application.Common;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.IServices;
using Lawyer.Application.IServices.AI;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Lawyer.Application.Services.SmartAnalysis
{
    public class DefenseService : IDefenseService
    {
        private readonly IUnitOfWork _unitOfWork;
        private readonly ILogger<DefenseService> _logger;
        private readonly IAIProviderFactory _aiProviderFactory;
        private readonly ICaseAccessValidator _caseAccessValidator;
        private readonly IAiUsageTrackingService _trackingService;
        private readonly IPromptService _promptService;
        private readonly IBackgroundJobClient? _backgroundJobs;
        private readonly IAiPointAccountingService? _points;

        private static readonly JsonSerializerOptions CamelCaseOptions = Common.JsonOptions.Serialize;
        private static readonly JsonSerializerOptions DeserializeOptions = Common.JsonOptions.Deserialize;

        public DefenseService(
            IUnitOfWork unitOfWork,
            ILogger<DefenseService> logger,
            IAIProviderFactory aiProviderFactory,
            ICaseAccessValidator caseAccessValidator,
            IAiUsageTrackingService trackingService,
            IPromptService promptService,
            IBackgroundJobClient? backgroundJobs = null,
            IAiPointAccountingService? points = null)
        {
            _unitOfWork = unitOfWork;
            _logger = logger;
            _aiProviderFactory = aiProviderFactory;
            _caseAccessValidator = caseAccessValidator;
            _trackingService = trackingService;
            _promptService = promptService;
            _backgroundJobs = backgroundJobs;
            _points = points;
        }

        private async Task TrackUsageAsync(Guid lawyerId, Guid? caseId, AiStepType step, string model, AIUsageMetadata? usage, string? runId)
        {
            // Hangfire jobs run in a different scope. Persist the execution key in the message.
            runId = Workflows.ExecutionUsage.Id.Value ?? runId;
            if (_backgroundJobs != null)
            {
                _backgroundJobs.Enqueue<IAiUsageTrackingService>(s =>
                    s.RecordGeminiUsageAsync(lawyerId, caseId, step, model, usage, CancellationToken.None, null, runId, "defense-memo"));
            }
            else
            {
                await _trackingService.RecordGeminiUsageAsync(lawyerId, caseId, step, model, usage, CancellationToken.None, null, runId, "defense-memo");
            }
        }

        private async Task<string> ResolveCaseTypeNameAsync(int caseTypeId, CancellationToken cancellationToken)
        {
            var caseType = await _unitOfWork.Repository<Core.Models.CaseType>()
                .FirstOrDefaultAsync(x => x.Id == caseTypeId, cancellationToken);
            return caseType?.Title ?? string.Empty;
        }

        private async Task<(Core.Models.Case? Case, Core.Models.FactAnalysis? FactAnalysis, IEnumerable<Core.Models.Defense> Defenses)>
            GetCaseWithAnalysisDataAsync(Guid caseId, CancellationToken cancellationToken)
        {
            var caseEntity = await _unitOfWork.Repository<Core.Models.Case>()
                .FirstOrDefaultAsync(x => x.Id == caseId, cancellationToken, x => x.CaseType);
            var factAnalysis = await _unitOfWork.Repository<Core.Models.FactAnalysis>()
                .FirstOrDefaultAsync(x => x.CaseId == caseId, cancellationToken);
            var defenses = await _unitOfWork.Repository<Core.Models.Defense>()
                .WhereAsync(x => x.CaseId == caseId, cancellationToken);

            return (caseEntity, factAnalysis, defenses);
        }

        private static DefenseDetailDto MapToDefenseDetailDto(Core.Models.Defense defense)
        {
            return new DefenseDetailDto
            {
                Id = defense.Id,
                DefenseTitle = defense.DefenseTitle,
                BasisFromCase = defense.BasisFromCase,
                Scope = defense.Scope,
                Strength = defense.Strength.ToString()
            };
        }

        private static Core.Enum.DefenseStrength ParseStrength(string strength)
        {
            return strength?.ToLower() switch
            {
                "strong" => Core.Enum.DefenseStrength.Strong,
                "medium" => Core.Enum.DefenseStrength.Medium,
                "weak" => Core.Enum.DefenseStrength.Weak,
                _ => Core.Enum.DefenseStrength.Medium
            };
        }

        private static Core.Enum.RequestLevel ParseRequestLevel(string level)
        {
            return level switch
            {
                "أصلي" => Core.Enum.RequestLevel.Primary,
                "احتياطي" => Core.Enum.RequestLevel.Subsidiary,
                "احتياطي كلي" => Core.Enum.RequestLevel.TotalSubsidiary,
                _ => Core.Enum.RequestLevel.Primary
            };
        }

        private static FinalPrayerItemDto MapToFinalPrayerDto(Core.Models.FinalPrayer prayer)
        {
            return new FinalPrayerItemDto
            {
                Id = prayer.Id,
                RequestLevel = prayer.Level switch
                {
                    Core.Enum.RequestLevel.Primary => "أصلي",
                    Core.Enum.RequestLevel.Subsidiary => "احتياطي",
                    Core.Enum.RequestLevel.TotalSubsidiary => "احتياطي كلي",
                    _ => "أصلي"
                },
                RequestText = prayer.RequestText
            };
        }

        public async Task<Result<CaseDefensesResultDto>> GenerateCaseDefensesAsync(
    CaseDefensesRequestDto request,
    string userId,
    CancellationToken cancellationToken)
{
    try
    {
        if (request.CaseId == Guid.Empty)
            return Result<CaseDefensesResultDto>.Error(System.Net.HttpStatusCode.BadRequest, "معرف القضية غير صالح");

        if (string.IsNullOrWhiteSpace(request.CaseFacts))
            return Result<CaseDefensesResultDto>.Error(System.Net.HttpStatusCode.BadRequest, "وقائع القضية مطلوبة");

        if (request.LegalAnalysis == null)
            return Result<CaseDefensesResultDto>.Error(System.Net.HttpStatusCode.BadRequest, "التحليل القانوني مطلوب");

        var caseEntity = await _unitOfWork
            .Repository<Core.Models.Case>()
            .FirstOrDefaultAsync(x => x.Id == request.CaseId, cancellationToken, x => x.CaseType);

        if (caseEntity == null)
            return Result<CaseDefensesResultDto>.Error(HttpStatusCode.NotFound, "القضية غير موجودة");

        var accessResult = await _caseAccessValidator.ValidateAsync(caseEntity.Id, userId, false, cancellationToken);
        if (!accessResult.Succeeded)
            return Result<CaseDefensesResultDto>.Error(accessResult.StatusCode, accessResult.Message);

        var finalPrompt = await BuildDefensesPromptAsync(caseEntity, request, cancellationToken);

        _logger.LogInformation("Generating defenses for Case ID: {CaseId}", request.CaseId);

        var aiProvider = _aiProviderFactory.GetProvider();
        var defensesModel = await _aiProviderFactory.GetModelForStepAsync(AiStepType.GenerateDefenses);
        var systemPromptContent = await _promptService.GetPromptIfExistsAsync(Path.Combine("المرحلة الأولى إعداد مذكرة الدفاع", "defense-step2-generate-defenses.txt"), cancellationToken);

        if (systemPromptContent == null)
            return Result<CaseDefensesResultDto>.Error(HttpStatusCode.InternalServerError, "Defenses system prompt file not found");

        var aiResult = await aiProvider.SendChatCompletionAsync(
            systemPromptContent,
            finalPrompt,
            AIRequestOptions.ForDefenses with { Model = defensesModel, StepType = AiStepType.GenerateDefenses },
            cancellationToken);

        if (!aiResult.Succeeded || string.IsNullOrWhiteSpace(aiResult.Data?.Content))
            return Result<CaseDefensesResultDto>.Error(HttpStatusCode.InternalServerError, "فشل في توليد الدفوع");

        var rawDefensesText = aiResult.Data.Content;
        var lawyerIdStr = userId;
        var lawyerId = !string.IsNullOrEmpty(lawyerIdStr) ? Guid.Parse(lawyerIdStr) : caseEntity.LawyerId;
        await TrackUsageAsync(lawyerId, request.CaseId, AiStepType.GenerateDefenses, defensesModel, aiResult.Data.Usage, request.RunId);

        var parsedDefenses = ParseDefensesJson(rawDefensesText);
        if (parsedDefenses == null)
            return Result<CaseDefensesResultDto>.Error(HttpStatusCode.InternalServerError, "فشل في تحليل الدفوع");

        var defensesToSave = (parsedDefenses.DefensesFormal ?? new List<DefenseDetailDto>())
            .Select(d => CreateDefenseEntity(request.CaseId, Core.Enum.DefenseType.Formal, d))
            .Concat((parsedDefenses.DefensesSubstantive ?? new List<DefenseDetailDto>())
                .Select(d => CreateDefenseEntity(request.CaseId, Core.Enum.DefenseType.Substantive, d)))
            .Concat((parsedDefenses.DefensesEvidentiary ?? new List<DefenseDetailDto>())
                .Select(d => CreateDefenseEntity(request.CaseId, Core.Enum.DefenseType.Evidentiary, d)))
            .Where(d => !AnalysisHelpers.UnsupportedVenue(d.DefenseTitle, request.CaseFacts))
            .ToList();

        if (defensesToSave.Count == 0)
            return Result<CaseDefensesResultDto>.Error(HttpStatusCode.UnprocessableEntity, "لا توجد دفوع مستندة إلى الوقائع المختارة. راجع بيانات الموطن والاختصاص.");

        await using var tx = await _unitOfWork.BeginTransactionAsync();

        var existingDefenses = await _unitOfWork.Repository<Core.Models.Defense>()
            .WhereAsync(x => x.CaseId == request.CaseId, cancellationToken);

        // Requests and memos built on the old defenses go into a restorable version, not next to the new ones.
        if (existingDefenses.Any())
        {
            await DefenseSnapshot.AddAsync(_unitOfWork, request.CaseId, "نسخة قبل إعادة توليد الدفوع", CancellationToken.None);
            await DefenseSnapshot.ClearFinishedJobsAsync(_unitOfWork, request.CaseId, DefenseSnapshot.AfterDefenses, CancellationToken.None);
            foreach (var prayer in await _unitOfWork.Repository<Core.Models.FinalPrayer>()
                         .WhereAsync(x => x.CaseId == request.CaseId, CancellationToken.None))
                _unitOfWork.Repository<Core.Models.FinalPrayer>().Delete(prayer);
        }

        foreach (var existing in existingDefenses)
            _unitOfWork.Repository<Core.Models.Defense>().Delete(existing);

        foreach (var d in defensesToSave)
            await _unitOfWork.Repository<Core.Models.Defense>().AddAsync(d);
        await _unitOfWork.SaveChangesAsync(CancellationToken.None);
        await tx.CommitAsync(CancellationToken.None);

        _logger.LogInformation("Saved {Count} defenses for Case ID: {CaseId}", defensesToSave.Count, request.CaseId);

        var result = new CaseDefensesResultDto
        {
            DefensesFormal = defensesToSave
                .Where(d => d.Type == Core.Enum.DefenseType.Formal)
                .Select(MapToDefenseDetailDto)
                .ToList(),
            DefensesSubstantive = defensesToSave
                .Where(d => d.Type == Core.Enum.DefenseType.Substantive)
                .Select(MapToDefenseDetailDto)
                .ToList(),
            DefensesEvidentiary = defensesToSave
                .Where(d => d.Type == Core.Enum.DefenseType.Evidentiary)
                .Select(MapToDefenseDetailDto)
                .ToList()
        };

        return Result<CaseDefensesResultDto>.Success(result, "تم توليد الدفوع القانونية بنجاح");
    }
    catch (Exception ex)
    {
        _logger.LogError(ex, "Error generating defenses for Case {CaseId}", request.CaseId);
        return Result<CaseDefensesResultDto>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء توليد الدفوع");
    }
}

        public async Task<Result<CaseDefensesResultDto>> GetDefensesByCaseIdAsync(Guid caseId, string userId, CancellationToken cancellationToken)
        {
            try
            {
                if (caseId == Guid.Empty)
                    return Result<CaseDefensesResultDto>.Error(System.Net.HttpStatusCode.BadRequest, "معرف القضية غير صالح");

                var caseEntity = await _unitOfWork.Repository<Core.Models.Case>()
                    .FirstOrDefaultAsync(x => x.Id == caseId, cancellationToken);

                if (caseEntity == null)
                    return Result<CaseDefensesResultDto>.Error(HttpStatusCode.NotFound, "القضية غير موجودة");

                var accessResult = await _caseAccessValidator.ValidateAsync(caseEntity.Id, userId, false, cancellationToken);
                if (!accessResult.Succeeded)
                    return Result<CaseDefensesResultDto>.Error(accessResult.StatusCode, accessResult.Message);

                var defenses = await _unitOfWork.Repository<Core.Models.Defense>()
                    .WhereAsync(x => x.CaseId == caseId, cancellationToken);

                var result = new CaseDefensesResultDto
                {
                    DefensesFormal = defenses
                        .Where(d => d.Type == Core.Enum.DefenseType.Formal)
                        .OrderByDescending(d => d.Strength)
                        .Select(MapToDefenseDetailDto)
                        .ToList(),

                    DefensesSubstantive = defenses
                        .Where(d => d.Type == Core.Enum.DefenseType.Substantive)
                        .OrderByDescending(d => d.Strength)
                        .Select(MapToDefenseDetailDto)
                        .ToList(),

                    DefensesEvidentiary = defenses
                        .Where(d => d.Type == Core.Enum.DefenseType.Evidentiary)
                        .OrderByDescending(d => d.Strength)
                        .Select(MapToDefenseDetailDto)
                        .ToList()
                };

                return Result<CaseDefensesResultDto>.Success(result, "تم جلب الدفوع بنجاح");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error getting defenses for case {CaseId}", caseId);
                return Result<CaseDefensesResultDto>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء جلب الدفوع");
            }
        }

        public async Task<Result<AnalyzeDefenseResponseDto>> AnalyzeDefenseAsync(
    AnalyzeDefenseRequestDto request,
    string userId,
    CancellationToken cancellationToken)
        {
            try
            {
                var hasTitleOverride = request.DefenseId == Guid.Empty;

                if (hasTitleOverride && string.IsNullOrWhiteSpace(request.DefenseTitle))
                    return Result<AnalyzeDefenseResponseDto>.Error(System.Net.HttpStatusCode.BadRequest, "يجب تحديد عنوان الدفع أو معرف دفع صالح");

                Core.Models.Defense? storedDefense = null;
                Core.Models.Defense defense;
                if (hasTitleOverride)
                {
                    if (request.CaseId == Guid.Empty)
                        return Result<AnalyzeDefenseResponseDto>.Error(System.Net.HttpStatusCode.BadRequest, "معرف القضية غير صالح");

                    defense = new Core.Models.Defense
                    {
                        Id = Guid.NewGuid(),
                        CaseId = request.CaseId,
                        Type = Core.Enum.DefenseType.Substantive,
                        DefenseTitle = request.DefenseTitle.Trim(),
                        BasisFromCase = request.BasisFromCase,
                        Scope = request.Scope,
                        Strength = Core.Enum.DefenseStrength.Medium
                    };
                }
                else
                {
                    storedDefense = await _unitOfWork.Repository<Core.Models.Defense>()
                        .FirstOrDefaultAsync(x => x.Id == request.DefenseId, cancellationToken);

                    if (storedDefense == null)
                        return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.NotFound, "الدفع غير موجود");

                    defense = storedDefense;
                }

                var caseEntity = await _unitOfWork.Repository<Core.Models.Case>()
                    .FirstOrDefaultAsync(x => x.Id == defense.CaseId, cancellationToken, x => x.CaseType);

                if (caseEntity == null)
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.NotFound, "القضية غير موجودة");

                var accessResult = await _caseAccessValidator.ValidateAsync(caseEntity.Id, userId, false, cancellationToken);
                if (!accessResult.Succeeded)
                    return Result<AnalyzeDefenseResponseDto>.Error(accessResult.StatusCode, accessResult.Message);

                var finalPrompt = await BuildDefenseAnalysisPromptAsync(defense, caseEntity, request.CaseFacts, cancellationToken);

                _logger.LogInformation("Analyzing defense {DefenseId} for Case {CaseId}", request.DefenseId, defense.CaseId);

                var aiProvider = _aiProviderFactory.GetProvider();
                var defenseAnalysisModel = await _aiProviderFactory.GetModelForStepAsync(AiStepType.AnalysisDefense);
                var systemPromptContent = await _promptService.GetPromptIfExistsAsync(Path.Combine("المرحلة الأولى إعداد مذكرة الدفاع", "defense-step3-analyze-defense.txt"), cancellationToken);

                if (systemPromptContent == null)
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.InternalServerError, "Defense analysis system prompt file not found");

                var aiResult = await aiProvider.SendChatCompletionAsync(
                    systemPromptContent,
                    finalPrompt,
                    AIRequestOptions.ForDefenseAnalysis with { Model = defenseAnalysisModel, StepType = AiStepType.AnalysisDefense,
                        KnowledgeQuery = $"{caseEntity.CaseType?.Title}\n{request.CaseFacts}\nDefense Title: {defense.DefenseTitle}" },
                    CancellationToken.None);

                if (!aiResult.Succeeded || string.IsNullOrWhiteSpace(aiResult.Data?.Content))
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.InternalServerError, "فشل في تحليل الدفع");

                var rawResponse = aiResult.Data.Content;
                var lawyerIdStr = userId;
                var lawyerId = !string.IsNullOrEmpty(lawyerIdStr) ? Guid.Parse(lawyerIdStr) : caseEntity.LawyerId;
                await TrackUsageAsync(lawyerId, defense.CaseId, AiStepType.AnalysisDefense, defenseAnalysisModel, aiResult.Data.Usage, request.RunId);

                var parsedResponse = ParseDefenseAnalysisJson(rawResponse);
                if (parsedResponse == null)
                {
                    _logger.LogError("AnalyzeDefense parse returned null for {DefenseId}. Raw AI response: {Raw}", request.DefenseId, PromptService.RedactForLog(rawResponse));
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.InternalServerError, "فشل في تحليل استجابة الدفع");
                }

                if (parsedResponse.Memorandum == null ||
                    (string.IsNullOrWhiteSpace(parsedResponse.Memorandum.Introduction) &&
                     string.IsNullOrWhiteSpace(parsedResponse.Memorandum.FactualBasis) &&
                     string.IsNullOrWhiteSpace(parsedResponse.Memorandum.LegalApplication)))
                {
                    _logger.LogError("AnalyzeDefense produced empty memorandum for {DefenseId}. Raw AI response: {Raw}", request.DefenseId, PromptService.RedactForLog(rawResponse));
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.InternalServerError, "تحليل الدفع رجع فارغاً. برجاء إعادة المحاولة.");
                }

                parsedResponse.DefenseId = defense.Id;
                parsedResponse.ClientDefenseId = string.IsNullOrWhiteSpace(request.ClientDefenseId)
                    ? defense.Id.ToString()
                    : request.ClientDefenseId;
                parsedResponse.DefenseTitle = defense.DefenseTitle;

                if (hasTitleOverride)
                {
                    _logger.LogInformation("Analyzed transient defense title for Case {CaseId}", defense.CaseId);
                }
                else
                {
                    var freshDefense = await _unitOfWork.Repository<Core.Models.Defense>()
                        .FirstOrDefaultAsync(x => x.Id == request.DefenseId, CancellationToken.None);
                    if (freshDefense != null)
                    {
                        freshDefense.AnalysisJson = JsonSerializer.Serialize(parsedResponse, CamelCaseOptions);
                        await _unitOfWork.Repository<Core.Models.Defense>().Update(freshDefense);
                        await _unitOfWork.SaveChangesAsync(CancellationToken.None);
                    }
                    else
                    {
                        // Nothing was kept for the lawyer, so the job must fail and give its point back.
                        _logger.LogWarning("Defense {DefenseId} was deleted before analysis could be saved (re-generation race).", request.DefenseId);
                        return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.Conflict, "تغيّرت الدفوع أثناء التحليل. أعد تحليل الدفع من القائمة الحالية.");
                    }
                }

                return Result<AnalyzeDefenseResponseDto>.Success(parsedResponse, "تم تحليل الدفع القانوني بنجاح");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error analyzing defense {DefenseId}", request.DefenseId);
                return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء تحليل الدفع");
            }
        }

        public async Task<Result<DefenseDetailDto>> CreateDefenseAsync(
            CreateDefenseRequestDto request,
            string userId,
            CancellationToken cancellationToken)
        {
            try
            {
                if (request.CaseId == Guid.Empty)
                    return Result<DefenseDetailDto>.Error(HttpStatusCode.BadRequest, "معرف القضية غير صالح");

                var title = request.DefenseTitle?.Trim();
                if (string.IsNullOrWhiteSpace(title))
                    return Result<DefenseDetailDto>.Error(HttpStatusCode.BadRequest, "عنوان الدفع مطلوب");

                var accessResult = await _caseAccessValidator.ValidateAsync(request.CaseId, userId, false, cancellationToken);
                if (!accessResult.Succeeded)
                    return Result<DefenseDetailDto>.Error(accessResult.StatusCode, accessResult.Message);

                var defenseType = Core.Enum.DefenseType.Substantive;
                if (!string.IsNullOrWhiteSpace(request.Type) && Enum.TryParse<Core.Enum.DefenseType>(request.Type, true, out var parsedType))
                {
                    defenseType = parsedType;
                }

                var defense = new Core.Models.Defense
                {
                    CaseId = request.CaseId,
                    Type = defenseType,
                    DefenseTitle = title,
                    BasisFromCase = string.IsNullOrWhiteSpace(request.BasisFromCase)
                        ? "دفع مضاف يدويًا بواسطة المحامي"
                        : request.BasisFromCase.Trim(),
                    Scope = string.IsNullOrWhiteSpace(request.Scope)
                        ? "دفع مضاف"
                        : request.Scope.Trim(),
                    Strength = Core.Enum.DefenseStrength.Medium
                };

                await _unitOfWork.Repository<Core.Models.Defense>().AddAsync(defense);
                await _unitOfWork.SaveChangesAsync(cancellationToken);

                return Result<DefenseDetailDto>.Success(MapToDefenseDetailDto(defense), "تمت إضافة الدفع بنجاح");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error creating defense for Case {CaseId}", request.CaseId);
                return Result<DefenseDetailDto>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء إضافة الدفع");
            }
        }

        public async Task<Result<DefenseDetailDto>> UpdateDefenseTitleAsync(
            Guid defenseId,
            UpdateDefenseTitleRequestDto request,
            string userId,
            CancellationToken cancellationToken)
        {
            try
            {
                if (defenseId == Guid.Empty)
                    return Result<DefenseDetailDto>.Error(HttpStatusCode.BadRequest, "معرف الدفع غير صالح");

                var title = request.DefenseTitle?.Trim();
                if (string.IsNullOrWhiteSpace(title))
                    return Result<DefenseDetailDto>.Error(HttpStatusCode.BadRequest, "عنوان الدفع مطلوب");

                var defense = await _unitOfWork.Repository<Core.Models.Defense>()
                    .FirstOrDefaultAsync(x => x.Id == defenseId, cancellationToken);

                if (defense == null)
                    return Result<DefenseDetailDto>.Error(HttpStatusCode.NotFound, "الدفع غير موجود");

                var accessResult = await _caseAccessValidator.ValidateAsync(defense.CaseId, userId, false, cancellationToken);
                if (!accessResult.Succeeded)
                    return Result<DefenseDetailDto>.Error(accessResult.StatusCode, accessResult.Message);

                defense.DefenseTitle = title;
                await _unitOfWork.Repository<Core.Models.Defense>().Update(defense);
                await _unitOfWork.SaveChangesAsync(cancellationToken);

                return Result<DefenseDetailDto>.Success(MapToDefenseDetailDto(defense), "تم تعديل عنوان الدفع بنجاح");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error updating defense title for Defense {DefenseId}", defenseId);
                return Result<DefenseDetailDto>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء تعديل عنوان الدفع");
            }
        }

        public async Task<Result<bool>> DeleteDefenseAsync(
            Guid defenseId,
            string userId,
            CancellationToken cancellationToken)
        {
            try
            {
                if (defenseId == Guid.Empty)
                    return Result<bool>.Error(HttpStatusCode.BadRequest, "معرف الدفع غير صالح");

                var defense = await _unitOfWork.Repository<Core.Models.Defense>()
                    .FirstOrDefaultAsync(x => x.Id == defenseId, cancellationToken);

                if (defense == null)
                    return Result<bool>.Error(HttpStatusCode.NotFound, "الدفع غير موجود");

                var accessResult = await _caseAccessValidator.ValidateAsync(defense.CaseId, userId, false, cancellationToken);
                if (!accessResult.Succeeded)
                    return Result<bool>.Error(accessResult.StatusCode, accessResult.Message);

                _unitOfWork.Repository<Core.Models.Defense>().Delete(defense);
                await _unitOfWork.SaveChangesAsync(cancellationToken);

                return Result<bool>.Success(true, "تم حذف الدفع بنجاح");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error deleting defense {DefenseId}", defenseId);
                return Result<bool>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء حذف الدفع");
            }
        }

        public async Task<Result<AnalyzeDefenseResponseDto>> GetDefenseAnalysisByDefenseIdAsync(
            Guid defenseId,
            string userId,
            CancellationToken cancellationToken)
        {
            try
            {
                if (defenseId == Guid.Empty)
                    return Result<AnalyzeDefenseResponseDto>.Error(System.Net.HttpStatusCode.BadRequest, "معرف الدفع غير صالح");

                var defense = await _unitOfWork.Repository<Core.Models.Defense>()
                    .FirstOrDefaultAsync(x => x.Id == defenseId, cancellationToken);

                if (defense == null)
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.NotFound, "الدفع غير موجود");

                var caseEntity = await _unitOfWork.Repository<Core.Models.Case>()
                    .FirstOrDefaultAsync(x => x.Id == defense.CaseId, cancellationToken, x => x.CaseType);

                if (caseEntity == null)
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.NotFound, "القضية غير موجودة");

                var accessResult = await _caseAccessValidator.ValidateAsync(caseEntity.Id, userId, false, cancellationToken);
                if (!accessResult.Succeeded)
                    return Result<AnalyzeDefenseResponseDto>.Error(accessResult.StatusCode, accessResult.Message);

                if (string.IsNullOrWhiteSpace(defense.AnalysisJson))
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.NotFound, "لا يوجد تحليل محفوظ لهذا الدفع");

                var storedAnalysis = ParseDefenseAnalysisJson(defense.AnalysisJson);
                if (storedAnalysis == null)
                    return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.InternalServerError, "تعذر قراءة تحليل الدفع المحفوظ");

                storedAnalysis.DefenseId = defenseId;

                return Result<AnalyzeDefenseResponseDto>.Success(storedAnalysis, "تم جلب تحليل الدفع المحفوظ بنجاح");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error getting stored analysis for defense {DefenseId}", defenseId);
                return Result<AnalyzeDefenseResponseDto>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء جلب تحليل الدفع");
            }
        }

        public async Task<Result<FinalRequirementsResponseDto>> GenerateFinalRequirementsAsync(
            FinalRequirementsRequestDto request,
            string userId,
            CancellationToken cancellationToken)
        {
            try
            {
                if (request.CaseId == Guid.Empty)
                    return Result<FinalRequirementsResponseDto>.Error(System.Net.HttpStatusCode.BadRequest, "معرف القضية غير صالح");

                var (caseEntity, factAnalysis, defenses) = await GetCaseWithAnalysisDataAsync(request.CaseId, cancellationToken);

                if (caseEntity == null)
                    return Result<FinalRequirementsResponseDto>.Error(HttpStatusCode.NotFound, "القضية غير موجودة");

                var accessResult = await _caseAccessValidator.ValidateAsync(caseEntity.Id, userId, false, cancellationToken);
                if (!accessResult.Succeeded)
                    return Result<FinalRequirementsResponseDto>.Error(accessResult.StatusCode, accessResult.Message);

                if (factAnalysis == null)
                    return Result<FinalRequirementsResponseDto>.Error(System.Net.HttpStatusCode.BadRequest, "لم يتم تحليل وقائع القضية بعد");

                var defensesForPrompt = SelectFinalRequirementsDefenses(request, defenses);
                if (defensesForPrompt == null)
                    return Result<FinalRequirementsResponseDto>.Error(HttpStatusCode.BadRequest, "الدفوع المختارة غير متاحة. ارجع إلى الدفوع واخترها مرة أخرى.");

                if (defensesForPrompt.Count == 0)
                    return Result<FinalRequirementsResponseDto>.Error(System.Net.HttpStatusCode.BadRequest, "لم يتم توليد الدفوع بعد");

                var finalPrompt = await BuildFinalRequirementsPromptAsync(
                    caseEntity, factAnalysis, defensesForPrompt, request.CaseFacts, cancellationToken);


                _logger.LogInformation("Generating final requirements for Case ID: {CaseId}", request.CaseId);

                var aiProvider = _aiProviderFactory.GetProvider();
                var finalReqModel = await _aiProviderFactory.GetModelForStepAsync(AiStepType.FinalRequirements);
                var systemPromptContent = await _promptService.GetPromptIfExistsAsync(Path.Combine("المرحلة الأولى إعداد مذكرة الدفاع", "defense-step4-final-requests.txt"), cancellationToken);

                if (systemPromptContent == null)
                    return Result<FinalRequirementsResponseDto>.Error(HttpStatusCode.InternalServerError, "Final requirements system prompt file not found");

                var aiResult = await aiProvider.SendChatCompletionAsync(
                    systemPromptContent,
                    finalPrompt,
                    AIRequestOptions.ForFinalRequirements with { Model = finalReqModel, StepType = AiStepType.FinalRequirements },
                    cancellationToken);

                if (!aiResult.Succeeded || string.IsNullOrWhiteSpace(aiResult.Data?.Content))
                    return Result<FinalRequirementsResponseDto>.Error(HttpStatusCode.InternalServerError, "فشل في توليد الطلبات النهائية");

                var rawText = aiResult.Data.Content;
                var lawyerIdStr = userId;
                var lawyerId = !string.IsNullOrEmpty(lawyerIdStr) ? Guid.Parse(lawyerIdStr) : caseEntity.LawyerId;
                await TrackUsageAsync(lawyerId, request.CaseId, AiStepType.FinalRequirements, finalReqModel, aiResult.Data.Usage, request.RunId);

                var parsedRequirements = ParseFinalRequirementsJson(rawText);
                if (parsedRequirements == null)
                    return Result<FinalRequirementsResponseDto>.Error(HttpStatusCode.InternalServerError, "فشل في تحليل استجابة الطلبات النهائية");

                var prayersToSave = parsedRequirements.FinalPrayers
                    .Where(p => !AnalysisHelpers.UnsupportedVenue(p.RequestText, request.CaseFacts))
                    .DistinctBy(p => p.RequestText.Trim())
                    .Select((p, index) => new Core.Models.FinalPrayer
                    {
                        CaseId = request.CaseId,
                        Level = ParseRequestLevel(p.RequestLevel),
                        RequestText = p.RequestText,
                        DisplayOrder = index
                    })
                    .ToList();

                if (prayersToSave.Count == 0)
                    return Result<FinalRequirementsResponseDto>.Error(HttpStatusCode.UnprocessableEntity, "راجع سند الطلبات وبيانات الموطن قبل الصياغة.");

                await using var tx = await _unitOfWork.BeginTransactionAsync();

                var existingPrayers = await _unitOfWork.Repository<Core.Models.FinalPrayer>()
                    .WhereAsync(x => x.CaseId == request.CaseId, cancellationToken);

                if (existingPrayers.Any())
                {
                    await DefenseSnapshot.AddAsync(_unitOfWork, request.CaseId, "نسخة قبل إعادة توليد الطلبات", CancellationToken.None);
                    await DefenseSnapshot.ClearFinishedJobsAsync(_unitOfWork, request.CaseId, DefenseSnapshot.AfterRequests, CancellationToken.None);
                }

                foreach (var existing in existingPrayers)
                    _unitOfWork.Repository<Core.Models.FinalPrayer>().Delete(existing);

                foreach (var p in prayersToSave)
                    await _unitOfWork.Repository<Core.Models.FinalPrayer>().AddAsync(p);
                await _unitOfWork.SaveChangesAsync(CancellationToken.None);
                await tx.CommitAsync(CancellationToken.None);

                _logger.LogInformation("Saved {Count} final prayers for Case ID: {CaseId}", prayersToSave.Count, request.CaseId);

                var result = new FinalRequirementsResponseDto
                {
                    FinalPrayers = prayersToSave.Select(MapToFinalPrayerDto).ToList()
                };

                return Result<FinalRequirementsResponseDto>.Success(
                    result,
                    "تم توليد الطلبات النهائية بنجاح");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error generating final requirements for Case {CaseId}", request.CaseId);
                return Result<FinalRequirementsResponseDto>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء توليد الطلبات النهائية");
            }
        }

        public async Task<Result<DefenseMemoDraftResponseDto>> GenerateDefenseMemoDraftAsync(
            DefenseMemoDraftRequestDto request,
            string userId,
            CancellationToken ct)
        {
            try
            {
                if (request.CaseId == Guid.Empty)
                    return Result<DefenseMemoDraftResponseDto>.Error(HttpStatusCode.BadRequest, "معرف القضية غير صالح");

                var caseEntity = await _unitOfWork.Repository<Core.Models.Case>()
                    .FirstOrDefaultAsync(x => x.Id == request.CaseId, ct, x => x.CaseType);

                if (caseEntity == null)
                    return Result<DefenseMemoDraftResponseDto>.Error(HttpStatusCode.NotFound, "القضية غير موجودة");

                var accessResult = await _caseAccessValidator.ValidateAsync(caseEntity.Id, userId, false, ct);
                if (!accessResult.Succeeded)
                    return Result<DefenseMemoDraftResponseDto>.Error(accessResult.StatusCode, accessResult.Message);

                var normalizedRequest = NormalizeDefenseMemoRequest(request, caseEntity);

                if (normalizedRequest.ApprovedDefenses.Count == 0)
                    return Result<DefenseMemoDraftResponseDto>.Error(HttpStatusCode.BadRequest, "يجب اختيار دفع واحد على الأقل لإصدار المذكرة");
                if (normalizedRequest.FinalRequests.Count == 0)
                    return Result<DefenseMemoDraftResponseDto>.Error(HttpStatusCode.BadRequest, "يجب اختيار طلب ختامي واحد على الأقل لإصدار المذكرة");

                _logger.LogInformation("Generating defense memo draft for Case ID: {CaseId}", request.CaseId);

                var aiProvider = _aiProviderFactory.GetProvider();
                var memoModel = await _aiProviderFactory.GetModelForStepAsync(AiStepType.DefenseMemoDraft);
                var lawyerId = ResolveLawyerGuid(userId, caseEntity.LawyerId);
                var inputFingerprint = ComputeDefenseMemoFingerprint(normalizedRequest);
                var checkpoint = await LoadDefenseMemoCheckpointAsync(request.JobId, inputFingerprint, ct);

                if (checkpoint.Frame == null)
                {
                    var frameResult = await GenerateDefenseMemoFrameAsync(
                        aiProvider,
                        memoModel,
                        normalizedRequest,
                        lawyerId,
                        ct);

                    if (!frameResult.Succeeded || frameResult.Data == null)
                        return Result<DefenseMemoDraftResponseDto>.Error(
                            frameResult.StatusCode,
                            frameResult.Message ?? "فشل في توليد أجزاء المذكرة الأساسية");

                    checkpoint.Frame = frameResult.Data;
                    await SaveDefenseMemoCheckpointAsync(request.JobId, checkpoint, ct);
                }

                var defenseSections = new List<DraftedDefenseSectionDto>();
                for (var i = 0; i < normalizedRequest.ApprovedDefenses.Count; i++)
                {
                    var defense = normalizedRequest.ApprovedDefenses[i];
                    var savedSection = checkpoint.DefenseSections.FirstOrDefault(section =>
                        section.SourceOrder == i && section.DefenseTitle == defense.DefenseTitle);
                    if (savedSection != null)
                    {
                        defenseSections.Add(savedSection);
                        continue;
                    }

                    var defenseResult = await GenerateSingleDefenseSectionAsync(
                        aiProvider,
                        memoModel,
                        normalizedRequest,
                        defense,
                        i,
                        lawyerId,
                        ct);

                    if (!defenseResult.Succeeded || defenseResult.Data == null)
                        return Result<DefenseMemoDraftResponseDto>.Error(
                            defenseResult.StatusCode,
                            defenseResult.Message ?? $"فشل في صياغة الدفع: {defense.DefenseTitle}");

                    defenseSections.Add(defenseResult.Data);
                    checkpoint.DefenseSections.Add(defenseResult.Data);
                    await SaveDefenseMemoCheckpointAsync(request.JobId, checkpoint, ct);
                }

                var memoHtml = AssembleDefenseMemoHtml(checkpoint.Frame, defenseSections);
                if (!HasHtmlContent(memoHtml))
                    return Result<DefenseMemoDraftResponseDto>.Error(HttpStatusCode.InternalServerError, "فشل في تجميع مذكرة الدفاع");

                return Result<DefenseMemoDraftResponseDto>.Success(
                    new DefenseMemoDraftResponseDto { MemoHtml = memoHtml },
                    "تم توليد مذكرة الدفاع بنجاح");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error generating defense memo for Case {CaseId}", request.CaseId);
                return Result<DefenseMemoDraftResponseDto>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء توليد مذكرة الدفاع");
            }
        }

        public async Task<Result<bool>> AbandonAnalysisAsync(Guid caseId, string lawyerId, CancellationToken ct)
        {
            try
            {
                var accessResult = await _caseAccessValidator.ValidateAsync(caseId, lawyerId, false, ct);
                if (!accessResult.Succeeded)
                    return Result<bool>.Error(accessResult.StatusCode, accessResult.Message);

                await using var tx = await _unitOfWork.BeginTransactionAsync();

                if (!await Workflows.WorkflowPlan.ArchiveAsync(_unitOfWork, caseId, Workflows.WorkflowPlan.Defense, ct))
                    return Result<bool>.Error(HttpStatusCode.Conflict, "ألغِ التشغيل التلقائي وانتظر إنهاء الطلب الحالي قبل فتح نسخة جديدة.");

                // Keep every step output so the lawyer can restore this version later.
                await DefenseSnapshot.AddAsync(_unitOfWork, caseId, "نسخة قبل إعادة التحليل", ct);

                var jobs = await Workflows.WorkflowJobs.ReleaseAndDeleteAsync(_unitOfWork, _points, caseId,
                    [AiStepType.FactAnalysis, .. DefenseSnapshot.AfterFacts], ct);
                if (jobs == null)
                    return Result<bool>.Error(HttpStatusCode.Conflict, Workflows.WorkflowJobs.BusyMessage);

                foreach (var f in await _unitOfWork.Repository<Core.Models.FactAnalysis>().WhereAsync(x => x.CaseId == caseId, ct))
                    _unitOfWork.Repository<Core.Models.FactAnalysis>().Delete(f);

                foreach (var d in await _unitOfWork.Repository<Core.Models.Defense>().WhereAsync(x => x.CaseId == caseId, ct))
                    _unitOfWork.Repository<Core.Models.Defense>().Delete(d);

                foreach (var p in await _unitOfWork.Repository<Core.Models.FinalPrayer>().WhereAsync(x => x.CaseId == caseId, ct))
                    _unitOfWork.Repository<Core.Models.FinalPrayer>().Delete(p);

                await _unitOfWork.SaveChangesAsync(ct);
                await tx.CommitAsync(CancellationToken.None);
                Workflows.WorkflowJobs.Stop(jobs);

                return Result<bool>.Success(true, "تم إلغاء التحليل بنجاح");
            }
            catch (DbUpdateConcurrencyException)
            {
                // The worker finished or changed a job first. The rollback kept its result and points.
                return Result<bool>.Error(HttpStatusCode.Conflict, Workflows.WorkflowJobs.BusyMessage);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error abandoning analysis for Case {CaseId}", caseId);
                return Result<bool>.Error(HttpStatusCode.InternalServerError, "حدث خطأ أثناء إلغاء التحليل");
            }
        }

        private async Task<string> BuildDefensesPromptAsync(
            Core.Models.Case caseEntity,
            CaseDefensesRequestDto request,
            CancellationToken cancellationToken)
        {
            var caseType = await ResolveCaseTypeNameAsync(caseEntity.CaseTypeId, cancellationToken);
            var context = PromptService.DefenseContext(caseEntity, caseType, request.CaseFacts);
            return $"{context}\n\nPrevious Legal Analysis Output:\n{AnalysisHelpers.SerializeForPrompt(request.LegalAnalysis)}";
        }

        private static Core.Models.Defense CreateDefenseEntity(Guid caseId, Core.Enum.DefenseType type, DefenseDetailDto dto)
        {
            return new Core.Models.Defense
            {
                CaseId = caseId,
                Type = type,
                DefenseTitle = dto.DefenseTitle,
                BasisFromCase = dto.BasisFromCase,
                Scope = dto.Scope,
                Strength = ParseStrength(dto.Strength)
            };
        }

        private static List<Core.Models.Defense>? SelectFinalRequirementsDefenses(
            FinalRequirementsRequestDto request, IEnumerable<Core.Models.Defense> storedDefenses)
        {
            // Requests queued before defense selection was supported did not carry a selection.
            if (request.SelectedDefenses == null) return storedDefenses.ToList();
            if (request.SelectedDefenses.Count == 0) return null;

            var storedById = storedDefenses.ToDictionary(defense => defense.Id);
            var selectedDefenses = new List<Core.Models.Defense>();
            foreach (var selection in request.SelectedDefenses)
            {
                if (selection == null) return null;
                if (selection.Id is Guid id)
                {
                    if (!storedById.Remove(id, out var defense)) return null;
                    selectedDefenses.Add(defense);
                }
                else
                {
                    if (!Enum.TryParse<DefenseType>(selection.Type, out var type) || !Enum.IsDefined(type) ||
                        string.IsNullOrWhiteSpace(selection.DefenseTitle)) return null;
                    selectedDefenses.Add(CreateDefenseEntity(request.CaseId, type, selection));
                }
            }
            return selectedDefenses;
        }

        private async Task<string> BuildDefenseAnalysisPromptAsync(
            Core.Models.Defense defense,
            Core.Models.Case caseEntity,
            string? caseFacts,
            CancellationToken cancellationToken)
        {
            var caseType = await ResolveCaseTypeNameAsync(caseEntity.CaseTypeId, cancellationToken);
            return $"{PromptService.DefenseContext(caseEntity, caseType, caseFacts)}\n\nDefense Title: {defense.DefenseTitle}";
        }

        private async Task<string> BuildFinalRequirementsPromptAsync(
            Core.Models.Case caseEntity,
            Core.Models.FactAnalysis factAnalysis,
            IEnumerable<Core.Models.Defense> defenses,
            string? caseFacts,
            CancellationToken cancellationToken)
        {
            var caseTypeName = await ResolveCaseTypeNameAsync(caseEntity.CaseTypeId, cancellationToken);

            var legalAnalysis = new CaseAnalysisResultDto
            {
                CaseType = caseTypeName,
                CaseNumber = Workflows.ReviewedFacts.CaseNumber(caseFacts, caseEntity.Number) ?? "........",
                CourtName = caseEntity.Court,
                LegalFactsSummary = JsonSerializer.Deserialize<List<string>>(factAnalysis.LegalFactsSummaryJson, CamelCaseOptions) ?? new(),
                DefendantsPositions = JsonSerializer.Deserialize<List<DefendantPositionDto>>(factAnalysis.DefendantsPositionsJson, CamelCaseOptions) ?? new(),
                EvidenceMap = JsonSerializer.Deserialize<List<EvidenceMapItemDto>>(factAnalysis.EvidenceMapJson, CamelCaseOptions) ?? new(),
                LegalAndTechnicalReviewPoints = JsonSerializer.Deserialize<List<string>>(factAnalysis.LegalAndTechnicalReviewPointsJson, CamelCaseOptions) ?? new(),
                PotentialLegalCharacterization = JsonSerializer.Deserialize<PotentialLegalCharacterizationDto>(factAnalysis.PotentialLegalCharacterizationJson, CamelCaseOptions) ?? new()
            };

            var defensesResult = new CaseDefensesResultDto
            {
                DefensesFormal = defenses
                    .Where(d => d.Type == Core.Enum.DefenseType.Formal)
                    .Select(MapToDefenseDetailDto)
                    .ToList(),
                DefensesSubstantive = defenses
                    .Where(d => d.Type == Core.Enum.DefenseType.Substantive)
                    .Select(MapToDefenseDetailDto)
                    .ToList(),
                DefensesEvidentiary = defenses
                    .Where(d => d.Type == Core.Enum.DefenseType.Evidentiary)
                    .Select(MapToDefenseDetailDto)
                    .ToList()
            };

            var context = PromptService.DefenseContext(caseEntity, caseTypeName, caseFacts);
            return $"{context}\n\nLegal Analysis:\n{AnalysisHelpers.SerializeForPrompt(legalAnalysis)}" +
                $"\n\nDefenses:\n{AnalysisHelpers.SerializeForPrompt(defensesResult)}";
        }

        private AnalyzeDefenseResponseDto? ParseDefenseAnalysisJson(string jsonText)
        {
            try
            {
                jsonText = AnalysisHelpers.TryExtractJsonPayload(jsonText);
                
                if (!string.IsNullOrWhiteSpace(jsonText) && jsonText.TrimStart().StartsWith("["))
                {
                    try
                    {
                        var listResult = JsonSerializer.Deserialize<List<AnalyzeDefenseResponseDto>>(jsonText, DeserializeOptions);
                        if (listResult != null && listResult.Count > 0)
                            return listResult[0];
                    }
                    catch (Exception ex) { _logger.LogDebug("Fallback JSON parse failed ({ErrorType})", ex.GetType().Name); }
                }

                var result = PromptService.DeserializeSnakeOrCamelJson<AnalyzeDefenseResponseDto>(jsonText);
                return result;
            }
            catch (Exception ex)
            {
                _logger.LogError("Failed to parse defense analysis JSON. Payload: {JsonText} ({ErrorType})", PromptService.RedactForLog(jsonText), ex.GetType().Name);
                return null;
            }
        }

        private CaseDefensesResultDto? ParseDefensesJson(string jsonText)
        {
            try
            {
                jsonText = AnalysisHelpers.TryExtractJsonPayload(jsonText);
                
                if (!string.IsNullOrWhiteSpace(jsonText) && jsonText.TrimStart().StartsWith("["))
                {
                    try
                    {
                        var listResult = JsonSerializer.Deserialize<List<CaseDefensesResultDto>>(jsonText, DeserializeOptions);
                        if (listResult != null && listResult.Count > 0)
                        {
                            return listResult[0];
                        }
                    }
                    catch (Exception ex) { _logger.LogDebug("Fallback JSON parse failed ({ErrorType})", ex.GetType().Name); }
                }

                var result = PromptService.DeserializeSnakeOrCamelJson<CaseDefensesResultDto>(jsonText);
                return result;
            }
            catch (Exception ex)
            {
                _logger.LogError("Failed to parse defenses JSON. Payload: {JsonText} ({ErrorType})", PromptService.RedactForLog(jsonText), ex.GetType().Name);
                return null;
            }
        }

        private FinalRequirementsResponseDto? ParseFinalRequirementsJson(string jsonText)
        {
            try
            {
                jsonText = AnalysisHelpers.TryExtractJsonPayload(jsonText);
                
                if (!string.IsNullOrWhiteSpace(jsonText) && jsonText.TrimStart().StartsWith("["))
                {
                    try
                    {
                        var listResult = JsonSerializer.Deserialize<List<FinalRequirementsResponseDto>>(jsonText, DeserializeOptions);
                        if (listResult != null && listResult.Count > 0)
                            return listResult[0];
                    }
                    catch (Exception ex) { _logger.LogDebug("Fallback JSON parse failed ({ErrorType})", ex.GetType().Name); }
                }

                var result = PromptService.DeserializeSnakeOrCamelJson<FinalRequirementsResponseDto>(jsonText);
                return result;
            }
            catch (Exception ex)
            {
                _logger.LogError("Failed to parse final requirements JSON. Payload: {JsonText} ({ErrorType})", PromptService.RedactForLog(jsonText), ex.GetType().Name);
                return null;
            }
        }

        private async Task<Result<DefenseMemoFrameSectionsDto>> GenerateDefenseMemoFrameAsync(
            IAIProvider aiProvider,
            string memoModel,
            DefenseMemoDraftRequestDto request,
            Guid lawyerId,
            CancellationToken ct)
        {
            var systemPrompt = await LoadDefenseMemoPromptFileAsync("defense-step5-frame.txt", ct);
            if (systemPrompt == null)
                return Result<DefenseMemoFrameSectionsDto>.Error(HttpStatusCode.InternalServerError, "Defense memo frame prompt file not found");

            var aiResult = await aiProvider.SendChatCompletionAsync(
                systemPrompt + "\n" + AnalysisHelpers.EvidenceRules,
                BuildDefenseMemoFrameUserPrompt(request),
                AIRequestOptions.ForAnalysis with { Model = memoModel, StepType = AiStepType.DefenseMemoDraft,
                    KnowledgeQuery = BuildDefenseMemoFrameUserPrompt(request) },
                ct);

            if (!aiResult.Succeeded || string.IsNullOrWhiteSpace(aiResult.Data?.Content))
                return Result<DefenseMemoFrameSectionsDto>.Error(HttpStatusCode.InternalServerError, "فشل في توليد مقدمة ووقائع وطلبات المذكرة");

            await TrackUsageAsync(lawyerId, request.CaseId, AiStepType.DefenseMemoDraft, memoModel, aiResult.Data.Usage, request.RunId);

            var frame = ParseDefenseMemoFrameJson(aiResult.Data.Content);
            if (frame == null)
                return Result<DefenseMemoFrameSectionsDto>.Error(HttpStatusCode.InternalServerError, "فشل في قراءة أجزاء المذكرة الأساسية");

            frame.OpeningHtml = SanitizeMemoHtml(frame.OpeningHtml);
            frame.FactsHtml = SanitizeMemoHtml(frame.FactsHtml);
            frame.RequestsHtml = SanitizeMemoHtml(frame.RequestsHtml);
            frame.ClosingHtml = SanitizeMemoHtml(frame.ClosingHtml);

            if (!IsValidFrame(frame))
                return Result<DefenseMemoFrameSectionsDto>.Error(HttpStatusCode.InternalServerError, "أجزاء المذكرة الأساسية غير مكتملة");

            return Result<DefenseMemoFrameSectionsDto>.Success(frame);
        }

        private async Task<DefenseMemoDraftCheckpointDto> LoadDefenseMemoCheckpointAsync(
            Guid jobId,
            string inputFingerprint,
            CancellationToken ct)
        {
            if (jobId == Guid.Empty)
                return CreateDefenseMemoCheckpoint(inputFingerprint);

            var job = await _unitOfWork.Repository<Core.Models.AiJob>()
                .FirstOrDefaultTrackedAsync(candidate => candidate.Id == jobId, ct);
            if (string.IsNullOrWhiteSpace(job?.ResultJson))
                return CreateDefenseMemoCheckpoint(inputFingerprint);

            try
            {
                var checkpoint = JsonSerializer.Deserialize<DefenseMemoDraftCheckpointDto>(job.ResultJson, DeserializeOptions);
                return checkpoint?.SchemaVersion == 1 && checkpoint.InputFingerprint == inputFingerprint
                    ? checkpoint
                    : CreateDefenseMemoCheckpoint(inputFingerprint);
            }
            catch (JsonException ex)
            {
                _logger.LogWarning("Ignoring invalid defense memo checkpoint for Job {JobId} ({ErrorType})", jobId, ex.GetType().Name);
                return CreateDefenseMemoCheckpoint(inputFingerprint);
            }
        }

        private async Task SaveDefenseMemoCheckpointAsync(
            Guid jobId,
            DefenseMemoDraftCheckpointDto checkpoint,
            CancellationToken ct)
        {
            if (jobId == Guid.Empty)
                return;

            var job = await _unitOfWork.Repository<Core.Models.AiJob>()
                .FirstOrDefaultTrackedAsync(candidate => candidate.Id == jobId, ct);
            if (job == null)
                throw new InvalidOperationException($"AI job {jobId} was not found while saving defense memo progress.");

            job.ResultJson = JsonSerializer.Serialize(checkpoint, CamelCaseOptions);
            // Each saved part renews the time limit, so a long memo is not stopped while it advances.
            job.StartedAt = DateTime.UtcNow;
            await _unitOfWork.SaveChangesAsync(ct);
        }

        private static DefenseMemoDraftCheckpointDto CreateDefenseMemoCheckpoint(string inputFingerprint) =>
            new() { InputFingerprint = inputFingerprint };

        private static string ComputeDefenseMemoFingerprint(DefenseMemoDraftRequestDto request)
        {
            var requestJson = JsonSerializer.Serialize(request, CamelCaseOptions);
            return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(requestJson)));
        }

        private async Task<Result<DraftedDefenseSectionDto>> GenerateSingleDefenseSectionAsync(
            IAIProvider aiProvider,
            string memoModel,
            DefenseMemoDraftRequestDto request,
            ApprovedDefenseInput defense,
            int sourceIndex,
            Guid lawyerId,
            CancellationToken ct)
        {
            var systemPrompt = await LoadDefenseMemoPromptFileAsync("defense-step5-single-defense.txt", ct);
            if (systemPrompt == null)
                return Result<DraftedDefenseSectionDto>.Error(HttpStatusCode.InternalServerError, "Defense memo single-defense prompt file not found");

            if (string.IsNullOrWhiteSpace(defense.DefenseTitle))
                return Result<DraftedDefenseSectionDto>.Error(HttpStatusCode.BadRequest, "عنوان الدفع مطلوب قبل إصدار المذكرة");

            var aiResult = await aiProvider.SendChatCompletionAsync(
                systemPrompt + "\n" + AnalysisHelpers.EvidenceRules,
                BuildSingleDefenseMemoUserPrompt(request, defense, sourceIndex),
                AIRequestOptions.ForAnalysis with { Model = memoModel, StepType = AiStepType.DefenseMemoDraft,
                    KnowledgeQuery = $"{request.CaseType}\n{string.Join("\n", request.LegalFactsSummary)}\nDefense Title: {defense.DefenseTitle}" },
                ct);

            if (!aiResult.Succeeded || string.IsNullOrWhiteSpace(aiResult.Data?.Content))
                return Result<DraftedDefenseSectionDto>.Error(HttpStatusCode.InternalServerError, $"فشل في صياغة الدفع: {defense.DefenseTitle}");

            await TrackUsageAsync(lawyerId, request.CaseId, AiStepType.DefenseMemoDraft, memoModel, aiResult.Data.Usage, request.RunId);

            var html = SanitizeMemoHtml(aiResult.Data.Content);
            if (!HasHtmlContent(html))
                return Result<DraftedDefenseSectionDto>.Error(HttpStatusCode.InternalServerError, $"صياغة الدفع رجعت فارغة: {defense.DefenseTitle}");

            return Result<DraftedDefenseSectionDto>.Success(new DraftedDefenseSectionDto
            {
                DefenseTitle = defense.DefenseTitle,
                DefenseType = defense.Type,
                SourceOrder = sourceIndex,
                Html = html
            });
        }

        private async Task<string?> LoadDefenseMemoPromptFileAsync(string fileName, CancellationToken ct)
        {
            return await _promptService.GetPromptIfExistsAsync(
                Path.Combine("المرحلة الأولى إعداد مذكرة الدفاع", fileName),
                ct);
        }

        private DefenseMemoFrameSectionsDto? ParseDefenseMemoFrameJson(string jsonText)
        {
            try
            {
                jsonText = AnalysisHelpers.TryExtractJsonPayload(jsonText);
                return PromptService.DeserializeSnakeOrCamelJson<DefenseMemoFrameSectionsDto>(jsonText);
            }
            catch (Exception ex)
            {
                _logger.LogError("Failed to parse defense memo frame JSON. Payload: {JsonText} ({ErrorType})", PromptService.RedactForLog(jsonText), ex.GetType().Name);
                return null;
            }
        }

        private static object MemoCaseData(DefenseMemoDraftRequestDto request) => new
        {
            request.CaseNumber,
            request.CaseType,
            request.CourtName,
            defendingParty = request.DefendingParty == "client" ? "الموكل" : "الخصم",
            defendedName = ResolveDefendedName(request),
            opposingName = request.DefendingParty == "client" ? request.ApponentName : request.ClientName,
            request.ReviewNotes,
            request.LegalFactsSummary,
            request.DefendantsPositions
        };

        private static string BuildDefenseMemoFrameUserPrompt(DefenseMemoDraftRequestDto request) =>
            AnalysisHelpers.SerializeForPrompt(new { caseData = MemoCaseData(request), request.FinalRequests });

        private static string BuildSingleDefenseMemoUserPrompt(
            DefenseMemoDraftRequestDto request, ApprovedDefenseInput defense, int sourceIndex) =>
            AnalysisHelpers.SerializeForPrompt(new
            {
                caseData = MemoCaseData(request),
                ordinal = GetArabicOrdinal(sourceIndex),
                defense
            });

        private static string AssembleDefenseMemoHtml(
            DefenseMemoFrameSectionsDto frame,
            IReadOnlyCollection<DraftedDefenseSectionDto> defenseSections)
        {
            var orderedDefenses = defenseSections
                .OrderBy(x => x.SourceOrder)
                .ToList();

            var sb = new StringBuilder();
            AppendMemoSection(sb, frame.OpeningHtml, addDividerAfter: true);
            AppendMemoSection(sb, frame.FactsHtml, addDividerAfter: true);

            sb.AppendLine("<h2 style=\"text-align:center;font-size:1.2rem;font-weight:800;text-decoration:underline;\">الدفـــــــــــاع</h2>");
            sb.AppendLine("<p style=\"line-height:2;text-align:justify;\">بادئ ذي بدء وقبل الخوض في الموضوع وعلى ضوء ما جاء بأوراق الدعوى ومستنداتها نلتمس في دعواه وذلك تأسيساً على:</p>");

            foreach (var defense in orderedDefenses)
            {
                AppendMemoSection(sb, defense.Html, addDividerAfter: false);
            }

            AppendDivider(sb);
            AppendMemoSection(sb, frame.RequestsHtml, addDividerAfter: true);
            AppendMemoSection(sb, frame.ClosingHtml, addDividerAfter: false);

            return SanitizeMemoHtml(sb.ToString());
        }

        private static void AppendMemoSection(StringBuilder sb, string? html, bool addDividerAfter)
        {
            if (string.IsNullOrWhiteSpace(html))
                return;

            sb.AppendLine(html.Trim());
            if (addDividerAfter)
                AppendDivider(sb);
        }

        private static void AppendDivider(StringBuilder sb)
        {
            sb.AppendLine("<hr style=\"border:none;border-top:1px solid rgba(0,0,0,0.08);margin:24px 0;\">");
        }

        private static bool IsValidFrame(DefenseMemoFrameSectionsDto frame)
        {
            return HasHtmlContent(frame.OpeningHtml)
                && HasHtmlContent(frame.FactsHtml)
                && HasHtmlContent(frame.RequestsHtml)
                && HasHtmlContent(frame.ClosingHtml);
        }

        private static bool HasHtmlContent(string? html)
        {
            if (string.IsNullOrWhiteSpace(html))
                return false;

            var textOnly = Regex.Replace(html, "<.*?>", string.Empty).Trim();
            return !string.IsNullOrWhiteSpace(WebUtility.HtmlDecode(textOnly));
        }

        private static string ResolveDefendedName(DefenseMemoDraftRequestDto request)
        {
            var defendedName = request.DefendingParty == "client" ? request.ClientName : request.ApponentName;
            return string.IsNullOrWhiteSpace(defendedName) ? request.ClientName : defendedName;
        }

        private static Guid ResolveLawyerGuid(string userId, Guid fallback)
        {
            return Guid.TryParse(userId, out var lawyerId) ? lawyerId : fallback;
        }

        private static string GetArabicOrdinal(int zeroBasedIndex)
        {
            return zeroBasedIndex switch
            {
                0 => "أولًا",
                1 => "ثانيًا",
                2 => "ثالثًا",
                3 => "رابعًا",
                4 => "خامسًا",
                5 => "سادسًا",
                6 => "سابعًا",
                7 => "ثامنًا",
                8 => "تاسعًا",
                9 => "عاشرًا",
                _ => $"{zeroBasedIndex + 1}-"
            };
        }

        private static DefenseMemoDraftRequestDto NormalizeDefenseMemoRequest(
            DefenseMemoDraftRequestDto request,
            Core.Models.Case caseEntity)
        {
            var defendingParty = IsKnownDefendingParty(caseEntity.DefendingParty)
                ? caseEntity.DefendingParty
                : IsKnownDefendingParty(request.DefendingParty)
                    ? request.DefendingParty
                    : "client";

            return new DefenseMemoDraftRequestDto
            {
                CaseId = request.CaseId,
                RunId = request.RunId,
                CaseNumber = FirstNonBlank(request.CaseNumber, caseEntity.Number),
                CaseType = FirstNonBlank(request.CaseType, caseEntity.CaseType?.Title),
                CourtName = NormalizeCourtName(FirstNonBlank(request.CourtName, caseEntity.Court)),
                ClientName = FirstNonBlank(request.ClientName, caseEntity.ClientName),
                ApponentName = FirstNonBlank(request.ApponentName, caseEntity.ApponentName),
                DefendingParty = defendingParty,
                ReviewNotes = request.ReviewNotes,
                LegalFactsSummary = request.LegalFactsSummary ?? new(),
                DefendantsPositions = request.DefendantsPositions ?? new(),
                ApprovedDefenses = request.ApprovedDefenses ?? new(),
                FinalRequests = request.FinalRequests ?? new()
            };
        }

        private static bool IsKnownDefendingParty(string? value)
            => value == "client" || value == "opponent";

        private static string FirstNonBlank(params string?[] values)
            => values.FirstOrDefault(v => !string.IsNullOrWhiteSpace(v))?.Trim() ?? string.Empty;

        private static string NormalizeCourtName(string? value)
        {
            var trimmed = value?.Trim() ?? string.Empty;
            return trimmed == "بدون محكمة" ? string.Empty : trimmed;
        }

        private static string SanitizeMemoHtml(string html)
        {
            if (string.IsNullOrWhiteSpace(html))
                return string.Empty;

            var sanitized = AnalysisHelpers.NormalizeCompanySalutation(html.Trim());

            sanitized = Regex.Replace(
                sanitized,
                @"\b(Gemini|Google Gemini|Claude|OpenAI|ChatGPT|DeepSeek|Deep Seek|LLM|AI model|language model|جميناي|جيمناي|جيمني|شات جي بي تي|شاتGPT|كلود|ديب سيك)\b",
                string.Empty,
                RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

            sanitized = Regex.Replace(
                sanitized,
                @"\b(أنا\s+(?:نموذج|موديل|ذكاء اصطناعي|مساعد)\s+تابع\s+لـ?\s*[^\r\n\.\،,]+)",
                string.Empty,
                RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

            sanitized = Regex.Replace(sanitized, @"```[\s\S]*?```", string.Empty);
            sanitized = Regex.Replace(sanitized, @"`([^`]+)`", "$1");

            sanitized = Regex.Replace(sanitized, @"^#{1,6}\s+", string.Empty, RegexOptions.Multiline);
            sanitized = Regex.Replace(sanitized, @"\*\*(.+?)\*\*", "<strong>$1</strong>");
            sanitized = Regex.Replace(sanitized, @"(?<!<strong>)\*(.+?)\*(?!</strong>)", "$1");

            return sanitized.Trim();
        }
    }
}
