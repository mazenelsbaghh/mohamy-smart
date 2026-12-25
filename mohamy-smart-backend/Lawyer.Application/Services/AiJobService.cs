using Hangfire;
using Hangfire.States;
using Lawyer.Application.Dtos.AiJobs;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.IServices;
using Lawyer.Application.Common.Interface;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using System.Data;
using System.Net;
using System.Text.Json;

namespace Lawyer.Application.Services
{
    public class AiJobService : IAiJobService
    {
        private const string UserCancelledMessage = "تم إلغاء التحليل بواسطة المستخدم";
        private const string ActiveJobRetryMessage = "لا يمكن إعادة المحاولة لأن التحليل ما زال قيد التنفيذ.";
        private readonly IApplicationDbContext _db;
        private readonly IBackgroundJobClient _hangfire;
        private readonly IAiJobNotificationService _notifications;
        private readonly ICaseAccessValidator _caseAccessValidator;
        private readonly IAiPointAccountingService _points;

        public AiJobService(
            IApplicationDbContext db,
            IBackgroundJobClient hangfire,
            IAiJobNotificationService notifications,
            ICaseAccessValidator caseAccessValidator,
            IAiPointAccountingService points)
        {
            _db = db;
            _hangfire = hangfire;
            _notifications = notifications;
            _caseAccessValidator = caseAccessValidator;
            _points = points;
        }

        public AiJobService(
            IApplicationDbContext db,
            IBackgroundJobClient hangfire,
            IAiJobNotificationService notifications,
            ICaseAccessValidator caseAccessValidator)
            : this(db, hangfire, notifications, caseAccessValidator, new AiPointAccountingService(db))
        {
        }

        public async Task<Result<List<AiJobStatusDto>>> GetAllByCaseAsync(
            Guid caseId,
            string userId,
            string? runId,
            string? workflowType,
            DateTime? since,
            bool includeLegacyActive,
            CancellationToken ct)
        {
            var accessResult = await ValidateCaseAccessAsync(caseId, userId, ct);
            if (!accessResult.Succeeded)
                return Result<List<AiJobStatusDto>>.Error(accessResult.StatusCode, accessResult.Message);

            var query = _db.AiJobs
                .AsNoTracking()
                .Where(j => j.CaseId == caseId);

            if (!string.IsNullOrWhiteSpace(runId))
            {
                query = query.Where(j =>
                    j.RunId == runId ||
                    (includeLegacyActive &&
                     j.RunId == null &&
                     (j.Status == AiJobStatus.Queued || j.Status == AiJobStatus.Processing)));
            }

            if (!string.IsNullOrWhiteSpace(workflowType))
            {
                query = query.Where(j =>
                    j.WorkflowType == workflowType ||
                    (includeLegacyActive &&
                     j.WorkflowType == null &&
                     (j.Status == AiJobStatus.Queued || j.Status == AiJobStatus.Processing)));
            }

            if (since.HasValue)
            {
                var cutoff = DateTime.SpecifyKind(since.Value, DateTimeKind.Utc).AddSeconds(-10);
                query = query.Where(j => j.CreatedAt >= cutoff || j.Status == AiJobStatus.Queued || j.Status == AiJobStatus.Processing);
            }

            var jobs = await query
                .OrderByDescending(j => j.CreatedAt)
                .Take(100)
                .ToListAsync(ct);

            return Result<List<AiJobStatusDto>>.Success(jobs
                .OrderBy(j => j.StepType)
                .ThenBy(j => j.CreatedAt)
                .Select(ToDto)
                .ToList());
        }

        public async Task<Result<AiJobStatusDto>> GetByCaseAndStepAsync(Guid caseId, AiStepType step, string userId, CancellationToken ct)
        {
            var accessResult = await ValidateCaseAccessAsync(caseId, userId, ct);
            if (!accessResult.Succeeded)
                return Result<AiJobStatusDto>.Error(accessResult.StatusCode, accessResult.Message);

            var job = await _db.AiJobs
                .AsNoTracking()
                .Where(j => j.CaseId == caseId && j.StepType == step)
                .OrderByDescending(j => j.CreatedAt)
                .FirstOrDefaultAsync(ct);

            if (job == null)
                return Result<AiJobStatusDto>.Error(HttpStatusCode.NotFound, "No job found for this case and step.");

            return Result<AiJobStatusDto>.Success(ToDto(job));
        }

        public Task<Result<AiJobStatusDto>> SubmitAsync(Guid caseId, SubmitAiJobDto dto, string userId, CancellationToken ct)
            => SubmitCoreAsync(caseId, dto, userId, ct, null);

        internal async Task<Result<AiJobStatusDto>> SubmitCoreAsync(Guid caseId, SubmitAiJobDto dto, string userId,
            CancellationToken ct, WorkflowExecution? execution, bool parallel = false)
        {
            var accessResult = await ValidateCaseAccessAsync(caseId, userId, ct);
            if (!accessResult.Succeeded)
                return Result<AiJobStatusDto>.Error(accessResult.StatusCode, accessResult.Message);

            if (dto.StepType == AiStepType.WorkflowReview && execution == null)
                return Result<AiJobStatusDto>.Error(HttpStatusCode.BadRequest, "ابدأ المراجعة من المسار.");
            // Network retries replay the same request. A deliberate regeneration gets a new ID.
            if (dto.RequestId is Guid requestId && requestId != Guid.Empty)
            {
                var previous = await _db.AiJobs.AsNoTracking().FirstOrDefaultAsync(j => j.Id == requestId, ct);
                if (previous != null)
                    return previous.CaseId == caseId && previous.StepType == dto.StepType &&
                           previous.RunId == dto.RunId && previous.WorkflowType == dto.WorkflowType &&
                           previous.StepNumber == dto.StepNumber
                        ? Result<AiJobStatusDto>.Success(ToDto(previous), HttpStatusCode.OK.ToString())
                        : Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict, "معرّف الطلب مستخدم بالفعل");
            }

            string? retryCheckpointJson = null;
            if (dto.RepeatIntent == AiRepeatIntent.RetryAfterFailure)
            {
                var activeRetry = !string.IsNullOrEmpty(dto.RunId) && dto.StepNumber.HasValue
                    ? await GetActiveJobEntityByRunAsync(caseId, dto.RunId, dto.WorkflowType, dto.StepNumber.Value, ct)
                    : await GetActiveJobAsync(caseId, dto.StepType, dto.RunId, ct);
                if (activeRetry != null)
                    return Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict, ActiveJobRetryMessage);

                var failedJob = await GetLatestFailedJobAsync(caseId, dto, ct);
                CancelAutomaticRetry(failedJob);
                retryCheckpointJson = GetDefenseMemoCheckpointJson(failedJob);
            }

            var dbContext = (DbContext)_db;

            try
            {
                await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);

                if (execution == null && Workflows.WorkflowPlan.ForStep(dto.StepType) is string route &&
                    await dbContext.Set<WorkflowExecution>().AnyAsync(x => !x.Archived && x.CaseId == caseId &&
                        x.Workflow == route && (x.State == ExecutionState.Running || x.State == ExecutionState.WaitingForPoints ||
                        x.State == ExecutionState.Paused ||
                        (x.State == ExecutionState.Review && x.Step == Workflows.WorkflowReview.BeforeAssembly)), ct))
                    return Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict, "المسار يعمل على الخادم. ألغِ التشغيل التلقائي قبل التعديل اليدوي.");

                if (!string.IsNullOrEmpty(dto.RunId) && dto.StepNumber.HasValue)
                {
                    var runJobResult = await GetActiveJobByRunAsync(caseId, dto.RunId, dto.WorkflowType!, dto.StepNumber.Value, userId, ct);
                    if (runJobResult.Succeeded && runJobResult.Data != null)
                    {
                        if (dto.RepeatIntent == AiRepeatIntent.RetryAfterFailure)
                            return Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict, ActiveJobRetryMessage);

                        await transaction.CommitAsync(ct);
                        return Result<AiJobStatusDto>.Success(runJobResult.Data, HttpStatusCode.OK.ToString());
                    }
                }
                else
                {
                    var activeJob = await GetActiveJobAsync(caseId, dto.StepType, dto.RunId, ct);
                    if (activeJob != null)
                    {
                        if (dto.RepeatIntent == AiRepeatIntent.RetryAfterFailure)
                            return Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict, ActiveJobRetryMessage);

                        await transaction.CommitAsync(ct);
                        return Result<AiJobStatusDto>.Success(ToDto(activeJob), HttpStatusCode.OK.ToString());
                    }
                }

                // A memo and the steps it is built from must not run together: the result would mix two versions.
                var clashing = ClashingSteps(dto.StepType);
                if (execution == null && clashing.Length > 0 && await _db.AiJobs.AnyAsync(j => j.CaseId == caseId &&
                        clashing.Contains(j.StepType) && (j.Status == AiJobStatus.Queued || j.Status == AiJobStatus.Processing), ct))
                    return Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict,
                        "توجد خطوة أخرى من المذكرة قيد التنفيذ. انتظر اكتمالها أو ألغها أولًا.");

                var lawyerId = await GetLawyerIdForCaseAsync(caseId, ct);
                await AiPointAccountingService.LockBalanceAsync(dbContext, lawyerId, ct);
                var repeatValidation = ValidateRepeatIntent(dto);
                if (!repeatValidation.Succeeded)
                    return Result<AiJobStatusDto>.Error(repeatValidation.StatusCode, repeatValidation.Message);

                var job = CreateQueuedJob(caseId, dto.StepType, dto.RunId, dto.WorkflowType, dto.StepNumber);
                if (dto.RequestId is Guid id && id != Guid.Empty) job.Id = id;
                job.ResultJson = retryCheckpointJson;

                // Persist the cursor, input for dispatch recovery, job and point hold in one transaction.
                if (execution != null)
                {
                    if (parallel)
                    {
                        execution.ParallelJobId = job.Id;
                        execution.ParallelInput = dto.InputJson;
                    }
                    else
                    {
                        execution.JobId = job.Id;
                        execution.PendingInput = dto.InputJson;
                    }
                    execution.Transition(ExecutionState.Running, delaySeconds: 3);
                }

                ApplyPointMetadata(job, dto);
                _db.AiJobs.Add(job);

                var reservation = await _points.ReserveJobStartAsync(job, lawyerId, ct);
                if (!reservation.Succeeded)
                    return Result<AiJobStatusDto>.Error(reservation.StatusCode, reservation.Message);

                await _db.SaveChangesAsync(ct);
                await transaction.CommitAsync(ct);

                await EnqueueJobAsync(job, dto.InputJson ?? "{}", ct);
                return Result<AiJobStatusDto>.Success(ToDto(job));
            }
            catch (DbUpdateException ex) when (IsDuplicateActiveJobViolation(ex))
            {
                dbContext.ChangeTracker.Clear();
                var existing = !string.IsNullOrEmpty(dto.RunId) && dto.StepNumber.HasValue
                    ? await GetActiveJobEntityByRunAsync(caseId, dto.RunId, dto.WorkflowType, dto.StepNumber.Value, ct)
                    : await GetActiveJobAsync(caseId, dto.StepType, dto.RunId, ct);
                if (existing != null)
                    return Result<AiJobStatusDto>.Success(ToDto(existing), HttpStatusCode.OK.ToString());

                throw;
            }
        }

        private static AiStepType[] ClashingSteps(AiStepType step) => step switch
        {
            AiStepType.FactAnalysis or AiStepType.GenerateDefenses or AiStepType.FinalRequirements => [AiStepType.DefenseMemoDraft],
            AiStepType.DefenseMemoDraft => [AiStepType.FactAnalysis, AiStepType.GenerateDefenses, AiStepType.FinalRequirements],
            _ => []
        };

        public async Task<Result<AiJobStatusDto>> RetryAsync(Guid caseId, AiStepType step, SubmitAiJobDto dto, string userId, CancellationToken ct)
        {
            var accessResult = await ValidateCaseAccessAsync(caseId, userId, ct);
            if (!accessResult.Succeeded)
                return Result<AiJobStatusDto>.Error(accessResult.StatusCode, accessResult.Message);

            var activeJob = await GetActiveJobAsync(caseId, step, dto.RunId, ct);
            if (activeJob != null)
                return Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict, ActiveJobRetryMessage);

            var existing = await _db.AiJobs
                .AsNoTracking()
                .Where(j => j.CaseId == caseId && j.StepType == step && j.Status == AiJobStatus.Failed)
                .OrderByDescending(j => j.CreatedAt)
                .FirstOrDefaultAsync(ct);

            if (existing == null)
                return Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict,
                    "Job is not in a failed state. Only failed jobs can be retried.");

            if (dto.RepeatIntent != AiRepeatIntent.RetryAfterFailure)
                CancelAutomaticRetry(existing);

            return await SubmitAsync(caseId, dto, userId, ct);
        }

        public async Task<Result<AiJobStatusDto>> CancelAsync(Guid caseId, AiStepType step, string userId, CancellationToken ct)
        {
            var accessResult = await ValidateCaseAccessAsync(caseId, userId, ct);
            if (!accessResult.Succeeded)
                return Result<AiJobStatusDto>.Error(accessResult.StatusCode, accessResult.Message);

            var job = await GetActiveJobAsync(caseId, step, null, ct);
            if (job == null)
            {
                return Result<AiJobStatusDto>.Error(HttpStatusCode.Conflict,
                    "لا يوجد تحليل جارٍ يمكن إلغاؤه لهذه الخطوة.");
            }

            if (!string.IsNullOrWhiteSpace(job.HangfireJobId))
            {
                BackgroundJob.Delete(job.HangfireJobId);
            }

            job.Status = AiJobStatus.Failed;
            job.ErrorMessage = UserCancelledMessage;
            job.CompletedAt = DateTime.UtcNow;
            job.HangfireJobId = null;
            var lawyerId = await GetLawyerIdForCaseAsync(caseId, ct);
            await _points.MarkNoChargeAsync(job, lawyerId, AiPointReasonCode.Cancelled, "لم يتم خصم أي نقاط لأن الطلب تم إلغاؤه.", ct);
            await _db.SaveChangesAsync(ct);
            await _notifications.NotifyJobFailedAsync(job);

            return Result<AiJobStatusDto>.Success(ToDto(job), "تم إلغاء التحليل بنجاح");
        }

        public async Task<Result<AiJobStatusDto?>> GetActiveJobByRunAsync(Guid caseId, string runId, string workflowType, int stepNumber, string userId, CancellationToken ct)
        {
            var accessResult = await ValidateCaseAccessAsync(caseId, userId, ct);
            if (!accessResult.Succeeded)
                return Result<AiJobStatusDto?>.Error(accessResult.StatusCode, accessResult.Message);

            var job = await _db.AiJobs
                .AsNoTracking()
                .Where(j => j.CaseId == caseId && j.RunId == runId && j.WorkflowType == workflowType && j.StepNumber == stepNumber
                            && (j.Status == AiJobStatus.Queued || j.Status == AiJobStatus.Processing))
                .OrderByDescending(j => j.CreatedAt)
                .FirstOrDefaultAsync(ct);

            if (job == null)
                return Result<AiJobStatusDto?>.Success(null);

            return Result<AiJobStatusDto?>.Success(ToDto(job));
        }

        public async Task<Result<bool>> IgnoreStaleCompletionAsync(Guid jobId, string activeRunId, string userId, CancellationToken ct)
        {
            var job = await _db.AiJobs.FindAsync(new object[] { jobId }, ct);
            if (job == null)
                return Result<bool>.Error(HttpStatusCode.NotFound, "Job not found.");

            var accessResult = await ValidateCaseAccessAsync(job.CaseId, userId, ct);
            if (!accessResult.Succeeded)
                return Result<bool>.Error(accessResult.StatusCode, accessResult.Message);

            if (job.RunId == activeRunId)
                return Result<bool>.Success(data: false);

            job.Status = AiJobStatus.Failed;
            job.ErrorCode = "StaleIgnored";
            job.ErrorMessage = "تم تجاهل نتيجة قديمة لأنها لا تخص نسخة سير العمل الحالية.";
            job.CompletedAt = DateTime.UtcNow;
            job.HangfireJobId = null;
            var lawyerId = await GetLawyerIdForCaseAsync(job.CaseId, ct);
            await _points.MarkNoChargeAsync(job, lawyerId, AiPointReasonCode.StaleIgnored, "لم يتم خصم أي نقاط لأن نتيجة الطلب أصبحت قديمة.", ct);
            await _db.SaveChangesAsync(ct);
            await _notifications.NotifyJobFailedAsync(job);

            return Result<bool>.Success(data: true);
        }

        public async Task<Result<AiJobStatusDto>> MarkConflictAsync(Guid jobId, string errorCode, string conflictMessage, string userId, CancellationToken ct)
        {
            var job = await _db.AiJobs.FindAsync(new object[] { jobId }, ct);
            if (job == null)
                return Result<AiJobStatusDto>.Error(HttpStatusCode.NotFound, "Job not found.");

            var accessResult = await ValidateCaseAccessAsync(job.CaseId, userId, ct);
            if (!accessResult.Succeeded)
                return Result<AiJobStatusDto>.Error(accessResult.StatusCode, accessResult.Message);

            job.Status = AiJobStatus.Conflict;
            job.ErrorCode = errorCode;
            job.ErrorMessage = conflictMessage;
            job.CompletedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);
            await _notifications.NotifyJobFailedAsync(job);

            return Result<AiJobStatusDto>.Success(ToDto(job));
        }

        public async Task CleanupStuckJobsAsync(CancellationToken ct)
        {
            // StartedAt moves with every saved part of a long memo, so this measures time without progress.
            var cutoffTime = DateTime.UtcNow.AddMinutes(-15);
            var queueCutoff = DateTime.UtcNow.AddMinutes(-5);

            var stuckJobs = await _db.AiJobs
                .Where(j => (j.Status == AiJobStatus.Processing && (j.StartedAt ?? j.CreatedAt) < cutoffTime) ||
                            (j.Status == AiJobStatus.Queued && j.CreatedAt < queueCutoff))
                .ToListAsync(ct);

            if (!stuckJobs.Any())
                return;

            foreach (var job in stuckJobs)
            {
                job.Status = AiJobStatus.Failed;
                job.ErrorMessage = "انتهت مهلة الطلب واستُرد الحجز.";
                job.ErrorCode = "Timeout";
                job.CompletedAt = DateTime.UtcNow;
                var lawyerId = await GetLawyerIdForCaseAsync(job.CaseId, ct);
                try
                {
                    await _points.MarkNoChargeAsync(job, lawyerId, AiPointReasonCode.Timeout, "لم يتم خصم أي نقاط لأن الطلب انتهت مهلته قبل اكتماله.", ct);
                    Workflows.ActiveWorkflowJobs.Stop(job.Id);
                    await _notifications.NotifyJobFailedAsync(job);
                }
                catch (DbUpdateConcurrencyException)
                {
                    ((DbContext)_db).ChangeTracker.Clear();
                    return;
                }
            }

        }

        private AiJobStatusDto ToDto(AiJob j) => new(
            j.Id, j.CaseId, j.StepType, j.Status,
            j.ResultJson, j.ErrorMessage, j.CreatedAt, j.CompletedAt,
            j.RunId, j.WorkflowType, j.StepNumber, j.ErrorCode, null,
            _points.BuildChargeMetadata(j));

        private async Task<AiJob?> GetActiveJobAsync(Guid caseId, AiStepType stepType, string? runId, CancellationToken ct)
        {
            if (stepType is AiStepType.AnalysisDefense or AiStepType.WorkflowReview && !string.IsNullOrEmpty(runId))
            {
                return await _db.AiJobs
                    .Where(j => j.CaseId == caseId && j.StepType == stepType && j.RunId == runId
                                && (j.Status == AiJobStatus.Queued || j.Status == AiJobStatus.Processing))
                    .OrderByDescending(j => j.CreatedAt)
                    .FirstOrDefaultAsync(ct);
            }

            return await _db.AiJobs
                .Where(j => j.CaseId == caseId && j.StepType == stepType
                            && (j.Status == AiJobStatus.Queued || j.Status == AiJobStatus.Processing))
                .OrderByDescending(j => j.CreatedAt)
                .FirstOrDefaultAsync(ct);
        }

        private async Task<AiJob?> GetLatestFailedJobAsync(Guid caseId, SubmitAiJobDto submission, CancellationToken ct)
        {
            var failedJobs = _db.AiJobs
                .AsNoTracking()
                .Where(job => job.CaseId == caseId
                              && job.StepType == submission.StepType
                              && job.Status == AiJobStatus.Failed);

            if (submission.StepType == AiStepType.AnalysisDefense && !string.IsNullOrEmpty(submission.RunId))
                failedJobs = failedJobs.Where(j => j.RunId == submission.RunId);
            if (!string.IsNullOrWhiteSpace(submission.RunId) && submission.StepNumber.HasValue)
            {
                failedJobs = failedJobs.Where(job => job.RunId == submission.RunId
                                                     && job.WorkflowType == submission.WorkflowType
                                                     && job.StepNumber == submission.StepNumber);
            }

            return await failedJobs
                .OrderByDescending(job => job.CreatedAt)
                .FirstOrDefaultAsync(ct);
        }

        private void CancelAutomaticRetry(AiJob? failedJob)
        {
            if (!string.IsNullOrWhiteSpace(failedJob?.HangfireJobId))
                _hangfire.ChangeState(failedJob.HangfireJobId, new DeletedState(), null);
        }

        private static string? GetDefenseMemoCheckpointJson(AiJob? failedJob)
        {
            if (failedJob?.StepType != AiStepType.DefenseMemoDraft || string.IsNullOrWhiteSpace(failedJob.ResultJson))
                return null;

            try
            {
                var checkpoint = JsonSerializer.Deserialize<DefenseMemoDraftCheckpointDto>(
                    failedJob.ResultJson,
                    Common.JsonOptions.Deserialize);
                return checkpoint?.SchemaVersion == 1 ? failedJob.ResultJson : null;
            }
            catch (JsonException)
            {
                return null;
            }
        }

        private async Task<AiJob?> GetActiveJobEntityByRunAsync(Guid caseId, string runId, string? workflowType, int stepNumber, CancellationToken ct)
        {
            return await _db.AiJobs
                .Where(j => j.CaseId == caseId && j.RunId == runId && j.WorkflowType == workflowType && j.StepNumber == stepNumber
                            && (j.Status == AiJobStatus.Queued || j.Status == AiJobStatus.Processing))
                .OrderByDescending(j => j.CreatedAt)
                .FirstOrDefaultAsync(ct);
        }

        private static AiJob CreateQueuedJob(Guid caseId, AiStepType stepType, string? runId, string? workflowType, int? stepNumber)
        {
            return new AiJob
            {
                CaseId = caseId,
                StepType = stepType,
                Status = AiJobStatus.Queued,
                RunId = runId,
                WorkflowType = workflowType,
                StepNumber = stepNumber,
            };
        }

        private void ApplyPointMetadata(AiJob job, SubmitAiJobDto dto)
        {
            job.PointCost = _points.ResolvePointCost(dto.StepType);
            job.ChargeState = AiChargeState.Pending;
            job.ChargedPoints = 0;
            job.ChargeReason = null;
            job.ChargedAt = null;
            job.IsRepeatAttempt = dto.RepeatIntent.HasValue;
            job.RepeatIntent = dto.RepeatIntent;
            job.ConfirmationAcceptedAt = dto.ConfirmationAcceptedAt;
        }

        private static Result<bool> ValidateRepeatIntent(SubmitAiJobDto dto)
        {
            if (dto.RepeatIntent.HasValue && dto.ConfirmationAcceptedAt == null)
            {
                return Result<bool>.Error(
                    HttpStatusCode.BadRequest,
                    "يجب تأكيد إعادة المحاولة قبل إرسال طلب جديد يستهلك نقاطًا.");
            }

            return Result<bool>.Success(result: true);
        }

        internal async Task EnqueueJobAsync(AiJob job, string inputJson, CancellationToken ct)
        {
            var hangfireId = _hangfire.Enqueue<AiJobWorker>(
                worker => worker.ProcessAsync(job.Id, inputJson, null));

            job.HangfireJobId = hangfireId;
            await _db.SaveChangesAsync(ct);
        }

        private static bool IsDuplicateActiveJobViolation(DbUpdateException ex)
        {
            var sqlErrorNumber = ex.InnerException?.GetType().GetProperty("Number")?.GetValue(ex.InnerException);
            return sqlErrorNumber is int errorNumber && (errorNumber == 2601 || errorNumber == 2627);
        }

        private async Task<Result<bool>> ValidateCaseAccessAsync(Guid caseId, string userId, CancellationToken ct)
        {
            if (string.IsNullOrWhiteSpace(userId))
                return Result<bool>.Error(HttpStatusCode.Unauthorized, "User not authenticated.");

            return await _caseAccessValidator.ValidateAsync(caseId, userId, false, ct);
        }

        private async Task<Guid> GetLawyerIdForCaseAsync(Guid caseId, CancellationToken ct)
        {
            var lawyerId = await _db.Cases
                .Where(c => c.Id == caseId)
                .Select(c => c.LawyerId)
                .FirstOrDefaultAsync(ct);

            if (lawyerId == Guid.Empty)
                throw new InvalidOperationException("Case not found.");

            return lawyerId;
        }
    }
}
