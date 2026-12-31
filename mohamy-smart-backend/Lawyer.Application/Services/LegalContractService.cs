using Microsoft.EntityFrameworkCore;
using Lawyer.Application.Common;
using Lawyer.Application.Dtos.AiPoints;
using Lawyer.Application.Dtos.Contracts;
using Lawyer.Application.IServices;
using Lawyer.Application.IServices.AI;
using Lawyer.Core.Common;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Lawyer.Application.Services
{
    public class LegalContractService : ILegalContractService
    {
        private readonly IUnitOfWork _unitOfWork;
        private readonly IAIProviderFactory _aiProviderFactory;
        private readonly IAiUsageTrackingService _trackingService;
        private readonly string _contentRootPath;
        private readonly ILogger<LegalContractService> _logger;

        // Required sections in AI output — used for validation
        private static readonly string[] RequiredSections = new[]
        {
            "عنوان_العقد", "افتتاحية_وأطراف", "البند_التمهيدي",
            "بنود_العقد", "التوقيعات"
        };

        private const int MaxRetryAttempts = 1;

        // Fixed contract type catalog — no DB table needed per spec
        private static readonly IReadOnlyList<ContractTypeOptionDto> ContractTypes = new List<ContractTypeOptionDto>
        {
            new ContractTypeOptionDto { Code = "lease",          DisplayNameAr = "عقد إيجار",           Description = "عقد إيجار عقار أو منقول", DisplayOrder = 1 },
            new ContractTypeOptionDto { Code = "sale",           DisplayNameAr = "عقد بيع",              Description = "عقد بيع منقول أو عقار",   DisplayOrder = 2 },
            new ContractTypeOptionDto { Code = "employment",     DisplayNameAr = "عقد عمل",              Description = "عقد توظيف وعمل",           DisplayOrder = 3 },
            new ContractTypeOptionDto { Code = "partnership",    DisplayNameAr = "عقد شراكة",            Description = "عقد شراكة تجارية",         DisplayOrder = 4 },
            new ContractTypeOptionDto { Code = "services",       DisplayNameAr = "عقد خدمات",            Description = "عقد تقديم خدمات مهنية",    DisplayOrder = 5 },
            new ContractTypeOptionDto { Code = "loan",           DisplayNameAr = "عقد قرض",              Description = "عقد إقراض مالي",            DisplayOrder = 6 },
            new ContractTypeOptionDto { Code = "power_attorney", DisplayNameAr = "توكيل رسمي",           Description = "توكيل رسمي عام أو خاص",    DisplayOrder = 7 },
            new ContractTypeOptionDto { Code = "contractor",     DisplayNameAr = "عقد مقاولة",           Description = "عقد أعمال مقاولات",        DisplayOrder = 8 },
            new ContractTypeOptionDto { Code = "agency",         DisplayNameAr = "عقد وكالة",            Description = "عقد وكالة تجارية",          DisplayOrder = 9 },
            new ContractTypeOptionDto { Code = "other",          DisplayNameAr = "عقد آخر",              Description = "أنواع عقود أخرى",           DisplayOrder = 10 },
        };

        private readonly PromptTemplateCache _promptCache;
        private readonly IAiPointAccountingService? _pointAccounting;

        // Generation always ends before a draft counts as abandoned.
        private static readonly TimeSpan GenerationTimeout = TimeSpan.FromMinutes(20);
        private static readonly TimeSpan StaleDraftAge = TimeSpan.FromMinutes(30);

        public LegalContractService(
            IUnitOfWork unitOfWork,
            IAIProviderFactory aiProviderFactory,
            IAiUsageTrackingService trackingService,
            IConfiguration config,
            ILogger<LegalContractService> logger,
            PromptTemplateCache promptCache,
            IAiPointAccountingService? pointAccounting = null)
        {
            _unitOfWork = unitOfWork;
            _aiProviderFactory = aiProviderFactory;
            _trackingService = trackingService;
            _contentRootPath = config.GetValue<string>("contentRoot") ?? Directory.GetCurrentDirectory();
            _logger = logger;
            _promptCache = promptCache;
            _pointAccounting = pointAccounting;
        }

        // ─── US1: Contract type catalog ──────────────────────────────────────────

        public Task<Result<IReadOnlyList<ContractTypeOptionDto>>> GetAvailableContractTypesAsync(
            CancellationToken cancellationToken)
        {
            return Task.FromResult(Result<IReadOnlyList<ContractTypeOptionDto>>.Success(ContractTypes));
        }

        // ─── US1 + US2: Create and generate a new legal contract ─────────────────

        public async Task<Result<LegalContractDetailsDto>> CreateLegalContractAsync(
            Guid lawyerId,
            Guid createdByUserId,
            CreateLegalContractRequestDto request,
            CancellationToken cancellationToken)
        {
            // 1. Validate contract type
            var contractType = ContractTypes.FirstOrDefault(t => t.Code == request.ContractTypeCode);
            if (contractType == null)
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.BadRequest,
                    "نوع العقد المحدد غير مدعوم. الرجاء اختيار نوع عقد صالح.");

            // 2. Validate client ownership
            var client = await _unitOfWork.Repository<Client>()
                .FirstOrDefaultAsync(c => c.Id == request.ClientId && c.LawyerId == lawyerId, cancellationToken);

            if (client == null)
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.NotFound,
                    "الموكل غير موجود أو لا ينتمي إلى محامي هذا الحساب.");

            // 3. Load the lawyer info for the prompt
            var lawyer = await _unitOfWork.Repository<Core.Models.Lawyer>()
                .FirstOrDefaultAsync(l => l.Id == lawyerId, cancellationToken,
                    l => l.ApplicationUser);

            if (lawyer == null)
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.NotFound, "ملف المحامي غير موجود.");

            if (_pointAccounting == null)
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.ServiceUnavailable, "خدمة النقاط غير متاحة حاليًا.");
            var availability = await _pointAccounting.ValidateCanStartAsync(
                lawyerId, AiStepType.LegalContractDraft, null, "LegalContract", cancellationToken);
            if (!availability.Succeeded)
                return Result<LegalContractDetailsDto>.Error(availability.StatusCode, availability.Message);

            // Generation continues when the browser disconnects. The same request again must not pay for a second copy.
            var runningSince = DateTime.UtcNow - StaleDraftAge;
            if (await _unitOfWork.Repository<LegalContract>().FirstOrDefaultAsync(c =>
                    c.LawyerId == lawyerId && c.ClientId == request.ClientId && c.ContractTypeCode == request.ContractTypeCode &&
                    c.Status == LegalContractStatus.DraftingRequested && c.CreatedAtUtc > runningSince &&
                    c.InputDetails == request.Details && c.CustomClauses == request.CustomClauses, cancellationToken) != null)
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.Conflict,
                    "يجري إنشاء هذا العقد الآن. ستجده في قائمة العقود عند اكتماله.");

            // 4. Get configured AI models for each pipeline step (admin-configurable)
            var step1Model = await _aiProviderFactory.GetModelForStepAsync(AiStepType.LegalContractAnalysis);
            var step2Model = await _aiProviderFactory.GetModelForStepAsync(AiStepType.LegalContractDraft);
            var step3Model = await _aiProviderFactory.GetModelForStepAsync(AiStepType.LegalContractReview);

            // 5. Load and fill prompt template
            string promptTemplate;
            try
            {
                promptTemplate = await _promptCache.GetAsync(Path.Combine("legal-contracts", "legal-contract-draft.txt"), cancellationToken);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to load legal contract prompt template");
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.InternalServerError,
                    "حدث خطأ داخلي عند تحميل قالب العقد.");
            }

            var lawyerInfo = $"المحامي: {lawyer.ApplicationUser?.FullName ?? "المحامي"}" +
                             (string.IsNullOrWhiteSpace(lawyer.LawFirmName) ? "" : $"\nمكتب المحاماة: {lawyer.LawFirmName}") +
                             (string.IsNullOrWhiteSpace(lawyer.BarNumber) ? "" : $"\nرقم القيد: {lawyer.BarNumber}");

            var systemPrompt = promptTemplate
                .Replace("{LAWYER_INFO}", lawyerInfo)
                .Replace("{CLIENT_NAME}", client.ClientName)
                .Replace("{CLIENT_NATIONAL_ID}", string.IsNullOrWhiteSpace(client.NationalId) ? "غير محدد" : client.NationalId)
                .Replace("{CLIENT_ADDRESS}", string.IsNullOrWhiteSpace(client.Address) ? "غير محدد" : client.Address)
                .Replace("{CLIENT_PHONE}", string.IsNullOrWhiteSpace(client.PhoneNumber) ? "غير محدد" : client.PhoneNumber)
                .Replace("{CLIENT_EMAIL}", string.IsNullOrWhiteSpace(client.Email) ? "غير محدد" : client.Email)
                .Replace("{CONTRACT_TYPE_NAME}", contractType.DisplayNameAr)
                .Replace("{INPUT_DETAILS}", DetailsPointer)
                .Replace("{CUSTOM_CLAUSES}", ClausesPointer);

            // 6. Persist a placeholder contract record
            var contract = new LegalContract
            {
                Id = Guid.NewGuid(),
                LawyerId = lawyerId,
                ClientId = request.ClientId,
                ContractTypeCode = request.ContractTypeCode,
                ContractTypeName = contractType.DisplayNameAr,
                InputDetails = request.Details,
                CustomClauses = request.CustomClauses,
                Status = LegalContractStatus.DraftingRequested,
                AiStepType = AiStepType.LegalContractDraft,
                ModelIdentifier = step2Model,
                CreatedAtUtc = DateTime.UtcNow,
                CreatedByUserId = createdByUserId,
            };

            await _unitOfWork.Repository<LegalContract>().AddAsync(contract);
            await _unitOfWork.SaveChangesAsync(cancellationToken);

            // From here the request token is ignored, so a closed browser cannot leave the draft half done.
            using var generation = new CancellationTokenSource(GenerationTimeout);
            try
            {
                return await GenerateContractAsync(contract, contractType, client, request, systemPrompt,
                    step1Model, step2Model, step3Model, generation.Token);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Contract generation stopped for {ContractId}", contract.Id);
                return await FailContractAsync(contract, HttpStatusCode.ServiceUnavailable, generation.IsCancellationRequested
                    ? "استغرق توليد العقد وقتًا أطول من المتوقع. حاول مرة أخرى أو اختصر التفاصيل."
                    : "فشل توليد مسودة العقد. الرجاء المحاولة مرة أخرى.");
            }
        }

        private const string DetailsPointer = "[التفاصيل داخل <contract_details> في رسالة المستخدم]";
        private const string ClausesPointer = "[البنود الخاصة داخل <custom_clauses> في رسالة المستخدم]";

        private async Task<Result<LegalContractDetailsDto>> FailContractAsync(LegalContract contract, HttpStatusCode code, string message)
        {
            contract.Status = LegalContractStatus.Failed;
            contract.GeneratedContent = null;
            contract.LastErrorMessage = message;
            await _unitOfWork.Repository<LegalContract>().Update(contract);
            await _unitOfWork.SaveChangesAsync(CancellationToken.None);
            return Result<LegalContractDetailsDto>.Error(code, message);
        }

        // A restart can stop a request before it records its result.
        private async Task FailStaleDraftsAsync(Guid lawyerId, CancellationToken cancellationToken)
        {
            var cutoff = DateTime.UtcNow - StaleDraftAge;
            var stale = await _unitOfWork.Repository<LegalContract>().AsQueryable().AsTracking()
                .Where(c => c.LawyerId == lawyerId && c.Status == LegalContractStatus.DraftingRequested && c.CreatedAtUtc < cutoff)
                .ToListAsync(cancellationToken);
            if (stale.Count == 0) return;
            foreach (var contract in stale)
            {
                contract.Status = LegalContractStatus.Failed;
                contract.LastErrorMessage = "توقف إنشاء العقد قبل اكتماله. لم تُخصم أي نقطة. أعد المحاولة.";
            }
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

        private async Task<Result<LegalContractDetailsDto>> GenerateContractAsync(
            LegalContract contract, ContractTypeOptionDto contractType, Client client, CreateLegalContractRequestDto request,
            string systemPrompt, string step1Model, string step2Model, string step3Model, CancellationToken cancellationToken)
        {
            var lawyerId = contract.LawyerId;
            // The lawyer's text is sent as input, apart from the drafting instructions.
            var contractData = AnalysisHelpers.AsData("contract_details", request.Details) + "\n\n" +
                AnalysisHelpers.AsData("custom_clauses", string.IsNullOrWhiteSpace(request.CustomClauses)
                    ? "لا توجد بنود خاصة إضافية." : request.CustomClauses);

            // ═══════════════════════════════════════════════════════════════
            // 3-STEP CONTRACT PIPELINE
            // Step 1: Analyze inputs → Step 2: Draft contract → Step 3: Review & polish
            // ═══════════════════════════════════════════════════════════════

            var legalQuestion = $"{contractType.DisplayNameAr}\n{request.Details}\n{request.CustomClauses}";
            var provider = _aiProviderFactory.GetProvider();

            // ─── STEP 1: Input Analysis ───────────────────────────────────
            _logger.LogInformation("Contract pipeline Step 1/3: Analyzing inputs for contract {ContractId}", contract.Id);

            string? step1Analysis = null;
            try
            {
                var step1Template = await _promptCache.GetAsync(Path.Combine("legal-contracts", "contract-step1-analysis.txt"), cancellationToken);

                var step1Prompt = step1Template
                    .Replace("{CONTRACT_TYPE_NAME}", contractType.DisplayNameAr)
                    .Replace("{INPUT_DETAILS}", DetailsPointer)
                    .Replace("{CUSTOM_CLAUSES}", ClausesPointer);

                var step1Options = AIRequestOptions.ForContractDraft with
                {
                    Model = step1Model,
                    StepType = AiStepType.LegalContractAnalysis
                };
                var step1Result = await provider.SendChatCompletionAsync(
                    step1Prompt, contractData + "\n\nحلل المدخلات الآن واستخرج العناصر الأساسية.", step1Options, cancellationToken);

                if (!step1Result.Succeeded || string.IsNullOrWhiteSpace(step1Result.Data?.Content))
                {
                    _logger.LogWarning("Contract Step 1 failed, falling back to direct drafting");
                }
                else
                {
                    step1Analysis = step1Result.Data.Content;
                    // Track Step 1 usage
                    await _trackingService.RecordGeminiUsageAsync(
                        lawyerId, null, AiStepType.LegalContractAnalysis,
                        step1Model, step1Result.Data.Usage, cancellationToken);
                }
            }
            catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
            {
                _logger.LogWarning(ex, "Failed to load Step 1 prompt, using raw input as fallback");
            }

            // ─── STEP 2: Contract Drafting ─────────────────────────────────
            _logger.LogInformation("Contract pipeline Step 2/3: Drafting contract {ContractId}", contract.Id);

            var draftData = step1Analysis == null ? contractData : contractData +
                "\n\n--- التحليل المنظم للمدخلات (تم استخراجه آليًا — استخدمه كمرجع إضافي) ---\n" +
                AnalysisHelpers.AsData("input_analysis", step1Analysis);

            Result<AIResponse>? step2Result = null;
            string? draftContent = null;
            string? incompleteDraft = null;
            int attempt = 0;
            var step2Options = AIRequestOptions.ForContractDraft with
            {
                Model = step2Model,
                StepType = AiStepType.LegalContractDraft,
                KnowledgeQuery = legalQuestion
            };

            while (attempt <= MaxRetryAttempts)
            {
                attempt++;
                var userPrompt = attempt == 1
                    ? "أنشئ العقد الآن وفق التعليمات والتنسيق المطلوب."
                    : "العقد السابق كان ناقصًا. أعد صياغته كاملًا بجميع الأقسام المطلوبة.";

                step2Result = await provider.SendChatCompletionAsync(
                    systemPrompt, $"{draftData}\n\n{userPrompt}", step2Options, cancellationToken);

                if (!step2Result.Succeeded || string.IsNullOrWhiteSpace(step2Result.Data?.Content))
                {
                    var errorMsg = CategorizeAiError(step2Result);
                    _logger.LogWarning("Contract Step 2 failed (attempt {Attempt}): {Error}", attempt, errorMsg);

                    if (attempt > MaxRetryAttempts && incompleteDraft == null)
                        return await FailContractAsync(contract, HttpStatusCode.ServiceUnavailable, errorMsg);
                    continue;
                }

                // Track Step 2 usage
                await _trackingService.RecordGeminiUsageAsync(
                    lawyerId, null, AiStepType.LegalContractDraft,
                    step2Model, step2Result.Data.Usage, cancellationToken);

                // Validate output sections
                var (isValid, missingSections) = ValidateContractOutput(step2Result.Data.Content);
                if (isValid)
                {
                    draftContent = step2Result.Data.Content;
                    break;
                }

                incompleteDraft = step2Result.Data.Content;
                _logger.LogWarning("Contract Step 2 output missing sections (attempt {Attempt}): {Missing}",
                    attempt, string.Join(", ", missingSections));
            }

            // Keep what we have if validation never passed. The response names the missing sections.
            if (string.IsNullOrWhiteSpace(draftContent))
                draftContent = incompleteDraft;

            if (string.IsNullOrWhiteSpace(draftContent))
                return await FailContractAsync(contract, HttpStatusCode.ServiceUnavailable,
                    "فشل توليد مسودة العقد. الرجاء المحاولة مرة أخرى.");

            // ─── STEP 3: Quality Review ───────────────────────────────────
            _logger.LogInformation("Contract pipeline Step 3/3: Reviewing contract {ContractId}", contract.Id);

            string finalContent = draftContent; // Default: use draft if review fails
            try
            {
                var step3Template = await _promptCache.GetAsync(Path.Combine("legal-contracts", "contract-step3-review.txt"), cancellationToken);

                var reviewSource = step1Analysis ??
                    $"=== موضوع_العقد ===\n{contractType.DisplayNameAr}\n\n" +
                    $"=== الالتزامات_الرئيسية ===\n{request.Details}\n\n" +
                    $"=== البنود_الخاصة_المؤكدة ===\n{request.CustomClauses ?? "لا توجد"}";
                var step3Prompt = step3Template
                    .Replace("{STEP1_ANALYSIS}", "[داخل <input_analysis> في رسالة المستخدم]")
                    .Replace("{STEP2_DRAFT}", "[داخل <draft> في رسالة المستخدم]");
                var step3Data = AnalysisHelpers.AsData("input_analysis", reviewSource) + "\n\n" + AnalysisHelpers.AsData("draft", draftContent);

                var step3Options = AIRequestOptions.ForContractDraft with
                {
                    Model = step3Model,
                    StepType = AiStepType.LegalContractReview,
                    KnowledgeQuery = legalQuestion
                };
                var step3Result = await provider.SendChatCompletionAsync(
                    step3Prompt, step3Data + "\n\nراجع العقد الآن وأخرج النسخة النهائية المحسنة.", step3Options, cancellationToken);

                if (step3Result.Succeeded && !string.IsNullOrWhiteSpace(step3Result.Data?.Content))
                {
                    // Track Step 3 usage
                    await _trackingService.RecordGeminiUsageAsync(
                        lawyerId, null, AiStepType.LegalContractReview,
                        step3Model, step3Result.Data.Usage, cancellationToken);

                    // Only use reviewed version if it's at least as complete as the draft
                    var (reviewValid, _) = ValidateContractOutput(step3Result.Data.Content);
                    if (reviewValid)
                    {
                        finalContent = step3Result.Data.Content;
                        _logger.LogInformation("Contract Step 3 review applied successfully for {ContractId}", contract.Id);
                    }
                    else
                    {
                        _logger.LogWarning("Contract Step 3 review output was incomplete, keeping Step 2 draft for {ContractId}", contract.Id);
                    }
                }
                else
                {
                    _logger.LogWarning("Contract Step 3 review failed, keeping Step 2 draft for {ContractId}", contract.Id);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to run Step 3 review, keeping Step 2 draft for {ContractId}", contract.Id);
            }

            // ─── Persist final content ────────────────────────────────────
            // The contract and its point are committed together, or neither is.
            Result<AiPointBalanceDto>? charge = null;
            var runId = contract.Id.ToString();
            // An incomplete contract is handed over with a warning and is not charged.
            var chargeable = IncompleteSections(finalContent).Length == 0 &&
                await _unitOfWork.Repository<AiPointTransaction>().FirstOrDefaultAsync(t =>
                    t.LawyerId == lawyerId && t.WorkflowType == "LegalContract" && t.WorkflowRunId == runId &&
                    t.TransactionType == AiPointTransactionType.Charge, CancellationToken.None) == null;
            await using (var transaction = await _unitOfWork.BeginSerializableTransactionAsync(CancellationToken.None))
            {
                if (chargeable)
                    charge = await _pointAccounting!.ChargeSuccessfulDirectActionAsync(lawyerId, AiStepType.LegalContractDraft, 1,
                        null, "LegalContract", runId, "تم خصم نقطة واحدة بعد إنشاء العقد.", CancellationToken.None);
                if (charge is not { Succeeded: false })
                {
                    contract.GeneratedContent = finalContent;
                    contract.Status = LegalContractStatus.Generated;
                    await _unitOfWork.Repository<LegalContract>().Update(contract);
                    await _unitOfWork.SaveChangesAsync(CancellationToken.None);
                    if (transaction != null) await transaction.CommitAsync(CancellationToken.None);
                }
            }
            if (charge is { Succeeded: false })
                return await FailContractAsync(contract, charge.StatusCode, charge.Message);

            return Result<LegalContractDetailsDto>.Created(MapToDetailsDto(contract, client.ClientName));
        }

        // ─── US3: List contracts ──────────────────────────────────────────────────

        public async Task<Result<PagedResponse<LegalContractDto>>> GetLegalContractsAsync(
            Guid lawyerId,
            int pageNumber,
            int pageSize,
            CancellationToken cancellationToken, string? searchQuery = null, Lawyer.Core.Enum.LegalContractStatus? status = null, bool includeFailedDrafts = false)
        {
            await FailStaleDraftsAsync(lawyerId, cancellationToken);
            var query = from c in _unitOfWork.Repository<LegalContract>().AsQueryable()
                        join cl in _unitOfWork.Repository<Client>().AsQueryable() on c.ClientId equals cl.Id
                        where c.LawyerId == lawyerId
                        select new { Contract = c, cl.ClientName };
            if (status.HasValue)
            {
                query = includeFailedDrafts && status == LegalContractStatus.DraftingRequested
                    ? query.Where(x => x.Contract.Status == LegalContractStatus.DraftingRequested || x.Contract.Status == LegalContractStatus.Failed)
                    : query.Where(x => x.Contract.Status == status.Value);
            }
            if (!string.IsNullOrWhiteSpace(searchQuery))
            {
                var term = searchQuery.Trim();
                query = query.Where(x => x.Contract.ContractTypeName.Contains(term) || x.ClientName.Contains(term));
            }
            var totalCount = await query.CountAsync(cancellationToken);
            var rows = await query.OrderByDescending(x => x.Contract.CreatedAtUtc).ThenBy(x => x.Contract.Id)
                .Skip((pageNumber - 1) * pageSize).Take(pageSize)
                .Select(x => new
                {
                    x.Contract.Id,
                    x.Contract.ContractTypeName,
                    x.Contract.ContractTypeCode,
                    x.ClientName,
                    x.Contract.Status,
                    x.Contract.CreatedAtUtc,
                })
                .ToListAsync(cancellationToken);
            var contracts = rows.Select(row => new LegalContractDto
            {
                ContractId = row.Id,
                ContractType = row.ContractTypeName,
                CategoryLabel = ContractTypes.FirstOrDefault(type => type.Code == row.ContractTypeCode)?.CategoryLabel,
                ClientName = row.ClientName,
                Status = row.Status.ToString(),
                CreatedAt = row.CreatedAtUtc,
                DetailAvailable = row.Status == LegalContractStatus.Generated,
            }).ToList();

            var paged = new PagedResponse<LegalContractDto>(contracts, pageNumber, pageSize, totalCount);
            return Result<PagedResponse<LegalContractDto>>.Success(paged);
        }

        // ─── US3: Get single contract ─────────────────────────────────────────────

        public async Task<Result<LegalContractDetailsDto>> GetLegalContractDetailsAsync(
            Guid lawyerId,
            Guid contractId,
            CancellationToken cancellationToken)
        {
            await FailStaleDraftsAsync(lawyerId, cancellationToken);
            var contract = await _unitOfWork.Repository<LegalContract>()
                .FirstOrDefaultAsync(c => c.Id == contractId, cancellationToken);

            if (contract == null)
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.NotFound, "العقد غير موجود.");

            if (contract.LawyerId != lawyerId)
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.Forbidden,
                    "لا يحق لك الوصول إلى هذا العقد.");

            var client = await _unitOfWork.Repository<Client>()
                .FirstOrDefaultAsync(c => c.Id == contract.ClientId, cancellationToken);

            return Result<LegalContractDetailsDto>.Success(
                MapToDetailsDto(contract, client?.ClientName ?? "غير محدد"));
        }

        public async Task<Result<IReadOnlyList<OfficeContractTemplateDto>>> GetOfficeTemplatesAsync(
            Guid lawyerId, CancellationToken cancellationToken)
        {
            var templates = await _unitOfWork.Repository<OfficeContractTemplate>().AsQueryable()
                .Where(template => template.LawyerId == lawyerId)
                .OrderBy(template => template.Title).ThenBy(template => template.Id)
                .Select(template => new OfficeContractTemplateDto(template.Id, template.Title, template.ContractTypeCode, template.Clauses))
                .ToListAsync(cancellationToken);

            if (!templates.Any(template => template.ContractTypeCode == "lease"))
            {
                templates.Insert(0, new OfficeContractTemplateDto(Guid.Empty, "صيغة إيجار محل", "lease",
                    "الأطراف\nوصف العين\nالقيمة الإيجارية\nالمدة"));
            }
            return Result<IReadOnlyList<OfficeContractTemplateDto>>.Success(templates);
        }

        public async Task<Result<OfficeContractTemplateDto>> SaveOfficeTemplateAsync(
            Guid lawyerId, SaveOfficeContractTemplateDto request, CancellationToken cancellationToken)
        {
            if (!ContractTypes.Any(type => type.Code == request.ContractTypeCode) ||
                string.IsNullOrWhiteSpace(request.Title) || string.IsNullOrWhiteSpace(request.Clauses))
            {
                return Result<OfficeContractTemplateDto>.Error(HttpStatusCode.BadRequest, "أدخل اسم الصيغة ونوع العقد والبنود.");
            }

            var title = request.Title.Trim();
            var clauses = request.Clauses.Trim();
            var repo = _unitOfWork.Repository<OfficeContractTemplate>();
            var existing = await repo.FirstOrDefaultAsync(template => template.LawyerId == lawyerId &&
                template.Title == title && template.ContractTypeCode == request.ContractTypeCode &&
                template.Clauses == clauses, cancellationToken);
            if (existing != null)
                return Result<OfficeContractTemplateDto>.Success(new OfficeContractTemplateDto(existing.Id, existing.Title, existing.ContractTypeCode, existing.Clauses));

            var template = new OfficeContractTemplate
            {
                Id = Guid.NewGuid(),
                LawyerId = lawyerId,
                Title = title,
                ContractTypeCode = request.ContractTypeCode,
                Clauses = clauses,
            };
            await repo.AddAsync(template);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            return Result<OfficeContractTemplateDto>.Created(new(template.Id, template.Title, template.ContractTypeCode, template.Clauses));
        }

        public async Task<Result<LegalContractDetailsDto>> ReviseContractAsync(
            Guid lawyerId, Guid contractId, ReviseLegalContractDto request, CancellationToken cancellationToken)
        {
            var contract = await _unitOfWork.Repository<LegalContract>().FirstOrDefaultTrackedAsync(
                item => item.Id == contractId && item.LawyerId == lawyerId, cancellationToken);
            if (contract == null)
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.NotFound, "العقد غير موجود.");
            if (contract.Status != LegalContractStatus.Generated || string.IsNullOrWhiteSpace(request.Content))
                return Result<LegalContractDetailsDto>.Error(HttpStatusCode.BadRequest, "يمكن تعديل نص عقد اكتملت صياغته فقط.");

            const string conflict = "تغيّر نص العقد منذ فتحه. حمّل أحدث نسخة قبل إعادة الحفظ.";
            if (!string.Equals(contract.GeneratedContent, request.Content, StringComparison.Ordinal))
            {
                if (!string.Equals(contract.GeneratedContent, request.ExpectedContent, StringComparison.Ordinal))
                    return Result<LegalContractDetailsDto>.Error(HttpStatusCode.Conflict, conflict);

                contract.GeneratedContent = request.Content;
                try { await _unitOfWork.SaveChangesAsync(cancellationToken); }
                catch (DbUpdateConcurrencyException)
                {
                    return Result<LegalContractDetailsDto>.Error(HttpStatusCode.Conflict, conflict);
                }
            }

            var client = await _unitOfWork.Repository<Client>().FirstOrDefaultAsync(x => x.Id == contract.ClientId, cancellationToken);
            return Result<LegalContractDetailsDto>.Success(MapToDetailsDto(contract, client?.ClientName ?? "غير محدد"));
        }

        // ─── Helpers ─────────────────────────────────────────────────────────────

        /// <summary>
        /// Validates that the AI-generated contract output contains all required sections.
        /// Uses the === section_name === markers defined in the prompt template.
        /// </summary>
        private static (bool IsValid, string[] MissingSections) ValidateContractOutput(string content)
        {
            var missing = IncompleteSections(content);
            return (missing.Length == 0, missing);
        }

        // Recomputed from the text, so an edit that adds the section also clears the warning.
        internal static string[] IncompleteSections(string? content)
        {
            var headings = Regex.Matches(content ?? "", @"={3,}[ \t]*([^=\r\n]+?)[ \t]*={3,}");
            var filled = headings.Where((heading, index) =>
                {
                    var start = heading.Index + heading.Length;
                    var end = index + 1 < headings.Count ? headings[index + 1].Index : content!.Length;
                    return content![start..end].Any(char.IsLetterOrDigit);
                })
                .Select(heading => SectionTitle(heading.Groups[1].Value)).ToHashSet();
            return RequiredSections.Select(SectionTitle).Where(section => !filled.Contains(section)).ToArray();
        }

        private static string SectionTitle(string name) => Regex.Replace(name, @"[_\s]+", " ").Trim();

        /// <summary>
        /// Categorizes AI errors into user-friendly Arabic messages.
        /// Follows Agent Tool Builder pattern: errors that help recovery.
        /// </summary>
        private static string CategorizeAiError(Result<AIResponse>? result)
        {
            if (result == null)
                return "حدث خطأ غير متوقع أثناء الاتصال بالذكاء الاصطناعي.";

            var msg = result.Message?.ToLowerInvariant() ?? "";

            if (msg.Contains("timeout") || msg.Contains("timed out") || msg.Contains("deadline"))
                return "استغرق توليد العقد وقتًا أطول من المتوقع. حاول مرة أخرى أو اختصر التفاصيل.";

            if (msg.Contains("rate limit") || msg.Contains("429") || msg.Contains("quota"))
                return "تم تجاوز حد الاستخدام المسموح حاليًا. انتظر دقيقة ثم حاول مرة أخرى.";

            if (msg.Contains("token") || msg.Contains("length") || msg.Contains("too long") || msg.Contains("الطول المسموح"))
                return "التفاصيل المدخلة طويلة جدًا. حاول اختصار التفاصيل أو البنود.";

            if (msg.Contains("content filter") || msg.Contains("safety") || msg.Contains("blocked"))
                return "المحتوى المدخل يحتوي على عناصر لا يمكن معالجتها. راجع التفاصيل والبنود.";

            if (msg.Contains("model") && (msg.Contains("not found") || msg.Contains("unavailable") || msg.Contains("deprecated")))
                return "الموديل المحدد في الإعدادات غير متاح حاليًا. تواصل مع المسؤول لتحديث إعدادات الموديل.";

            if (msg.Contains("unauthorized") || msg.Contains("401") || msg.Contains("api key"))
                return "خطأ في مفتاح الذكاء الاصطناعي. تواصل مع المسؤول لمراجعة الإعدادات.";

            return "فشل توليد مسودة العقد. الرجاء المحاولة مرة أخرى أو التواصل مع الدعم.";
        }

        private static LegalContractDetailsDto MapToDetailsDto(LegalContract contract, string clientName)
        {
            return new LegalContractDetailsDto
            {
                ContractId = contract.Id,
                ContractTypeCode = contract.ContractTypeCode,
                ContractTypeName = contract.ContractTypeName,
                ClientId = contract.ClientId,
                ClientName = clientName,
                InputDetails = contract.InputDetails,
                CustomClauses = contract.CustomClauses,
                GeneratedContent = contract.GeneratedContent ?? string.Empty,
                Status = contract.Status,
                AiStepType = contract.AiStepType,
                ModelIdentifier = contract.ModelIdentifier,
                CreatedAtUtc = contract.CreatedAtUtc,
                IncompleteSections = contract.Status == LegalContractStatus.Generated ? IncompleteSections(contract.GeneratedContent) : [],
            };
        }
    }
}
