using Lawyer.Application.Common.Interface;
using Lawyer.Application.Dtos.AiPoints;
using Lawyer.Application.IServices;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using System.Net;

namespace Lawyer.Application.Services
{
    public class AiPointAccountingService : IAiPointAccountingService
    {
        private readonly IApplicationDbContext _db;
        private readonly ILogger<AiPointAccountingService> _logger;

        public AiPointAccountingService(IApplicationDbContext db, ILogger<AiPointAccountingService>? logger = null)
        {
            _db = db;
            _logger = logger ?? NullLogger<AiPointAccountingService>.Instance;
        }

        // SQL Server serializes spend decisions for this lawyer across all API and Hangfire workers.
        // A review may have tracked the subscription before a long provider call. Refresh it under the lock.
        internal static async Task LockBalanceAsync(DbContext context, Guid lawyerId, CancellationToken ct)
        {
            if (context.Database.ProviderName != "Microsoft.EntityFrameworkCore.SqlServer") return;
            await context.Database.ExecuteSqlInterpolatedAsync(
                $"SELECT Id FROM LawyerSubscriptions WITH (UPDLOCK, ROWLOCK) WHERE LawyerId = {lawyerId}", ct);
            foreach (var entry in context.ChangeTracker.Entries<LawyerSubscription>()
                         .Where(e => e.Entity.LawyerId == lawyerId && e.State == EntityState.Unchanged).ToList())
                await entry.ReloadAsync(ct);
        }

        private async Task<Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction?> BeginSpendAsync(Guid lawyerId, CancellationToken ct)
        {
            var context = (DbContext)_db;
            if (context.Database.ProviderName != "Microsoft.EntityFrameworkCore.SqlServer") return null;
            var transaction = context.Database.CurrentTransaction == null ? await context.Database.BeginTransactionAsync(ct) : null;
            try
            {
                await LockBalanceAsync(context, lawyerId, ct);
                return transaction;
            }
            catch
            {
                if (transaction != null) await transaction.DisposeAsync();
                throw;
            }
        }

        private const int WorkflowPointCost = 1;

        public int ResolvePointCost(AiStepType stepType)
        {
            return stepType switch
            {
                AiStepType.Ocr => 1,
                _ => WorkflowPointCost
            };
        }

        public async Task<Result<AiPointBalanceDto>> GetCurrentBalanceAsync(Guid lawyerId, CancellationToken ct)
        {
            await using var spend = await BeginSpendAsync(lawyerId, ct);
            var subscription = await GetActiveSubscriptionAsync(lawyerId, ct);
            if (subscription == null)
            {
                return Result<AiPointBalanceDto>.Error(
                    HttpStatusCode.BadRequest,
                    "لا يوجد اشتراك نشط لاستخدام ميزات الذكاء الاصطناعي.");
            }

            if (subscription.EndDate < DateTime.UtcNow)
            {
                subscription.IsActive = false;
                await _db.SaveChangesAsync(ct);
                if (spend != null) await spend.CommitAsync(ct);
                return Result<AiPointBalanceDto>.Error(
                    HttpStatusCode.BadRequest,
                    "انتهى الاشتراك الحالي. يرجى تجديد الاشتراك لاستخدام ميزات الذكاء الاصطناعي.");
            }

            await SyncUsedRequestsFromTransactionsAsync(subscription, ct);
            var balance = await ReadBalanceAsync(subscription, ct);
            if (spend != null) await spend.CommitAsync(ct);
            return Result<AiPointBalanceDto>.Success(balance);
        }

        public async Task<Result<AiPointBalanceDto>> ValidateCanStartAsync(
            Guid lawyerId,
            AiStepType stepType,
            string? runId,
            string? workflowType,
            CancellationToken ct)
        {
            var cost = ResolvePointCost(stepType);

            var balanceResult = await GetCurrentBalanceAsync(lawyerId, ct);
            if (!balanceResult.Succeeded || balanceResult.Data == null)
            {
                return balanceResult;
            }

            if (cost > 0 && balanceResult.Data.Available < cost)
            {
                return Result<AiPointBalanceDto>.Error(
                    HttpStatusCode.PaymentRequired,
                    "رصيد النقاط غير كافٍ لتشغيل هذا الطلب.");
            }

            return balanceResult;
        }

        public async Task<Result<AiChargeMetadataDto>> ReserveJobStartAsync(AiJob job, Guid lawyerId, CancellationToken ct)
        {
            // A job is the billable unit, even when several jobs share one workflow run.
            if (job.ChargeState == AiChargeState.Held || job.ChargeState == AiChargeState.Charged)
                return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job));

            var effectiveCost = ResolvePointCost(job.StepType);
            job.PointCost = effectiveCost;
            var subscription = await GetActiveSubscriptionAsync(lawyerId, ct);
            if (subscription == null)
            {
                return Result<AiChargeMetadataDto>.Error(
                    HttpStatusCode.BadRequest,
                    "لا يوجد اشتراك نشط لاستخدام ميزات الذكاء الاصطناعي.");
            }

            if (subscription.EndDate < DateTime.UtcNow)
            {
                subscription.IsActive = false;
                await _db.SaveChangesAsync(ct);
                return Result<AiChargeMetadataDto>.Error(
                    HttpStatusCode.BadRequest,
                    "انتهى الاشتراك الحالي. يرجى تجديد الاشتراك لاستخدام ميزات الذكاء الاصطناعي.");
            }

            await SyncUsedRequestsFromTransactionsAsync(subscription, ct);

            var limit = subscription.GetEffectiveAiRequestsLimit();
            if (subscription.UsedAiRequests + effectiveCost > limit)
            {
                return Result<AiChargeMetadataDto>.Error(
                    HttpStatusCode.PaymentRequired,
                    "رصيد النقاط غير كافٍ لتشغيل هذا الطلب.");
            }

            var before = subscription.UsedAiRequests;
            subscription.UsedAiRequests += effectiveCost;
            job.ChargeState = AiChargeState.Held;
            job.ChargedPoints = 0;
            job.ChargeReason = $"تم حجز {FormatPoints(effectiveCost)} لحين اكتمال الطلب.";

            AddHoldTransaction(subscription, job, effectiveCost, before);

            await _db.SaveChangesAsync(ct);
            return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job, await ReadBalanceAsync(subscription, ct)));
        }

        public async Task<Result<AiPointBalanceDto>> ChargeSuccessfulDirectActionAsync(
            Guid lawyerId,
            AiStepType stepType,
            int pointCost,
            Guid? caseId,
            string? workflowType,
            string? workflowRunId,
            string messageAr,
            CancellationToken ct)
        {
            await using var spend = await BeginSpendAsync(lawyerId, ct);
            var subscription = await GetActiveSubscriptionAsync(lawyerId, ct);
            if (subscription == null)
            {
                return Result<AiPointBalanceDto>.Error(
                    HttpStatusCode.BadRequest,
                    "لا يوجد اشتراك نشط لاستخدام ميزات الذكاء الاصطناعي.");
            }

            if (subscription.EndDate < DateTime.UtcNow)
            {
                subscription.IsActive = false;
                await _db.SaveChangesAsync(ct);
                if (spend != null) await spend.CommitAsync(ct);
                return Result<AiPointBalanceDto>.Error(
                    HttpStatusCode.BadRequest,
                    "انتهى الاشتراك الحالي. يرجى تجديد الاشتراك لاستخدام ميزات الذكاء الاصطناعي.");
            }

            if (pointCost <= 0)
            {
                return Result<AiPointBalanceDto>.Success(await ReadBalanceAsync(subscription, ct));
            }

            var limit = subscription.GetEffectiveAiRequestsLimit();
            if (subscription.UsedAiRequests + pointCost > limit)
            {
                return Result<AiPointBalanceDto>.Error(
                    HttpStatusCode.PaymentRequired,
                    "رصيد النقاط غير كافٍ لتشغيل هذا الطلب.");
            }

            var before = subscription.UsedAiRequests;
            subscription.UsedAiRequests += pointCost;

            var charge = new AiPointTransaction
            {
                LawyerId = lawyerId,
                LawyerSubscriptionId = subscription.Id,
                AiJobId = null,
                CaseId = caseId,
                WorkflowType = workflowType,
                WorkflowRunId = workflowRunId,
                StepType = stepType,
                TransactionType = AiPointTransactionType.Charge,
                Points = pointCost,
                BalanceBefore = before,
                BalanceAfter = subscription.UsedAiRequests,
                ReasonCode = AiPointReasonCode.Success,
                MessageAr = messageAr
            };
            _db.AiPointTransactions.Add(charge);

            try { await _db.SaveChangesAsync(ct); }
            catch
            {
                // The caller may still save its failure on this context. Leave no pending charge behind.
                _db.AiPointTransactions.Remove(charge);
                subscription.UsedAiRequests = before;
                throw;
            }
            if (spend != null) await spend.CommitAsync(ct);
            LogPointDeduction(lawyerId, subscription.Id, null, caseId, workflowType, workflowRunId, stepType, pointCost, before, subscription.UsedAiRequests, messageAr);

            return Result<AiPointBalanceDto>.Success(await ReadBalanceAsync(subscription, ct));
        }

        public async Task<Result<AiPointBalanceDto>> RecordNoChargeDirectActionAsync(
            Guid lawyerId,
            AiStepType stepType,
            Guid? caseId,
            string? workflowType,
            string? workflowRunId,
            string messageAr,
            CancellationToken ct)
        {
            var subscription = await GetActiveSubscriptionAsync(lawyerId, ct);
            if (subscription == null || subscription.EndDate < DateTime.UtcNow)
            {
                return Result<AiPointBalanceDto>.Success(
                    new AiPointBalanceDto(0, 0, 0, 0, false, messageAr),
                    messageAr);
            }

            _db.AiPointTransactions.Add(new AiPointTransaction
            {
                LawyerId = lawyerId,
                LawyerSubscriptionId = subscription.Id,
                AiJobId = null,
                CaseId = caseId,
                WorkflowType = workflowType,
                WorkflowRunId = workflowRunId,
                StepType = stepType,
                TransactionType = AiPointTransactionType.NoCharge,
                Points = 0,
                BalanceBefore = subscription.UsedAiRequests,
                BalanceAfter = subscription.UsedAiRequests,
                ReasonCode = AiPointReasonCode.Success,
                MessageAr = messageAr
            });

            await _db.SaveChangesAsync(ct);
            return Result<AiPointBalanceDto>.Success(await ReadBalanceAsync(subscription, ct), messageAr);
        }

        public async Task<Result<AiChargeMetadataDto>> ChargeSuccessfulJobAsync(AiJob job, Guid lawyerId, CancellationToken ct)
        {
            if (job.PointCost <= 0)
            {
                job.ChargeState = AiChargeState.NoCharge;
                job.ChargedPoints = 0;
                job.ChargeReason = "هذا الطلب لا يستهلك نقاطًا.";
                await _db.SaveChangesAsync(ct);
                return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job));
            }

            if (job.ChargeState == AiChargeState.Charged)
            {
                return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job));
            }

            if (job.ChargeState == AiChargeState.Held)
            {
                var heldSubscription = await GetActiveSubscriptionAsync(lawyerId, ct);
                var holdTransaction = await _db.AiPointTransactions
                    .Where(t => t.AiJobId == job.Id && t.TransactionType == AiPointTransactionType.Hold)
                    .OrderByDescending(t => t.CreatedAt)
                    .FirstOrDefaultAsync(ct);

                if (holdTransaction != null)
                {
                    holdTransaction.TransactionType = AiPointTransactionType.Charge;
                    holdTransaction.ReasonCode = AiPointReasonCode.Success;
                    holdTransaction.MessageAr = $"تم خصم {FormatPoints(job.PointCost)} بعد اكتمال الطلب بنجاح.";
                }

                job.ChargeState = AiChargeState.Charged;
                job.ChargedPoints = job.PointCost;
                job.ChargedAt = DateTime.UtcNow;
                job.ChargeReason = $"تم خصم {FormatPoints(job.PointCost)} بعد اكتمال الطلب بنجاح.";
                await _db.SaveChangesAsync(ct);
                return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job, heldSubscription == null ? null : await ReadBalanceAsync(heldSubscription, ct)));
            }

            var existingCharge = await _db.AiPointTransactions
                .AsNoTracking()
                .AnyAsync(t => t.AiJobId == job.Id && t.TransactionType == AiPointTransactionType.Charge, ct);
            if (existingCharge)
            {
                job.ChargeState = AiChargeState.Charged;
                job.ChargedPoints = job.PointCost;
                job.ChargedAt ??= DateTime.UtcNow;
                job.ChargeReason ??= $"تم خصم {FormatPoints(job.PointCost)} بعد اكتمال الطلب بنجاح.";
                await _db.SaveChangesAsync(ct);
                return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job));
            }

            var subscription = await GetActiveSubscriptionAsync(lawyerId, ct);
            if (subscription == null || subscription.EndDate < DateTime.UtcNow)
            {
                job.ChargeState = AiChargeState.NoCharge;
                job.ChargedPoints = 0;
                job.ChargeReason = "لم يتم خصم أي نقاط لأن الاشتراك غير نشط وقت اكتمال الطلب.";
                await _db.SaveChangesAsync(ct);
                return Result<AiChargeMetadataDto>.Error(HttpStatusCode.Conflict, job.ChargeReason);
            }

            var limit = subscription.GetEffectiveAiRequestsLimit();
            if (subscription.UsedAiRequests + job.PointCost > limit)
            {
                job.ChargeState = AiChargeState.NoCharge;
                job.ChargedPoints = 0;
                job.ChargeReason = "لم يتم خصم أي نقاط لأن رصيد الاشتراك غير كافٍ وقت اكتمال الطلب.";
                await _db.SaveChangesAsync(ct);
                return Result<AiChargeMetadataDto>.Error(HttpStatusCode.PaymentRequired, job.ChargeReason);
            }

            var before = subscription.UsedAiRequests;
            subscription.UsedAiRequests += job.PointCost;
            job.ChargeState = AiChargeState.Charged;
            job.ChargedPoints = job.PointCost;
            job.ChargedAt = DateTime.UtcNow;
            job.ChargeReason = $"تم خصم {FormatPoints(job.PointCost)} بعد اكتمال الطلب بنجاح.";

            _db.AiPointTransactions.Add(new AiPointTransaction
            {
                LawyerId = lawyerId,
                LawyerSubscriptionId = subscription.Id,
                AiJobId = job.Id,
                CaseId = job.CaseId,
                WorkflowType = job.WorkflowType,
                WorkflowRunId = job.RunId,
                StepType = job.StepType,
                TransactionType = AiPointTransactionType.Charge,
                Points = job.PointCost,
                BalanceBefore = before,
                BalanceAfter = subscription.UsedAiRequests,
                ReasonCode = AiPointReasonCode.Success,
                MessageAr = job.ChargeReason
            });

            await _db.SaveChangesAsync(ct);
            LogPointDeduction(lawyerId, subscription.Id, job.Id, job.CaseId, job.WorkflowType, job.RunId, job.StepType, job.PointCost, before, subscription.UsedAiRequests, job.ChargeReason);
            return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job, await ReadBalanceAsync(subscription, ct)));
        }

        public async Task<Result<AiChargeMetadataDto>> MarkNoChargeAsync(AiJob job, Guid lawyerId, AiPointReasonCode reasonCode, string messageAr, CancellationToken ct)
        {
            if (job.ChargeState == AiChargeState.Charged)
            {
                return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job));
            }

            if (job.ChargeState == AiChargeState.Held)
            {
                return await RestoreHoldAsync(job, lawyerId, reasonCode, messageAr, ct);
            }

            job.ChargeState = AiChargeState.NoCharge;
            job.ChargedPoints = 0;
            job.ChargeReason = messageAr;

            var subscription = await GetActiveSubscriptionAsync(lawyerId, ct);
            if (subscription != null)
            {
                await AddTransactionAsync(subscription, job, AiPointTransactionType.NoCharge, 0, reasonCode, messageAr, ct);
            }

            await _db.SaveChangesAsync(ct);
            return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job, subscription == null ? null : await ReadBalanceAsync(subscription, ct)));
        }

        public async Task<Result<AiChargeMetadataDto>> RestoreHoldAsync(AiJob job, Guid lawyerId, AiPointReasonCode reasonCode, string messageAr, CancellationToken ct)
        {
            if (job.ChargeState != AiChargeState.Held)
                return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job));

            await using var spend = await BeginSpendAsync(lawyerId, ct);
            var hold = await _db.AiPointTransactions.AsNoTracking()
                .SingleOrDefaultAsync(t => t.LawyerId == lawyerId && t.AiJobId == job.Id &&
                    t.TransactionType == AiPointTransactionType.Hold, ct);
            if (hold == null)
                return Result<AiChargeMetadataDto>.Error(HttpStatusCode.Conflict, "تعذّر العثور على الحجز الأصلي.");

            var subscription = await _db.LawyerSubscriptions.IgnoreQueryFilters()
                .SingleAsync(s => s.Id == hold.LawyerSubscriptionId && s.LawyerId == lawyerId, ct);
            job.ChargeState = AiChargeState.Restored;
            job.ChargedPoints = 0;
            job.ChargeReason = messageAr;
            var restored = await _db.AiPointTransactions.AnyAsync(t =>
                t.AiJobId == job.Id && t.TransactionType == AiPointTransactionType.Restore, ct);
            if (!restored)
            {
                var before = subscription.UsedAiRequests;
                job.PointCost = hold.Points;
                subscription.UsedAiRequests = Math.Max(0, before - hold.Points);
                AddRestoreTransaction(subscription, job, before, reasonCode);
            }
            await _db.SaveChangesAsync(ct);
            if (spend != null) await spend.CommitAsync(ct);
            var active = await GetActiveSubscriptionAsync(lawyerId, ct);
            return Result<AiChargeMetadataDto>.Success(BuildChargeMetadata(job, active == null ? null : await ReadBalanceAsync(active, ct)));
        }

        public AiChargeMetadataDto BuildChargeMetadata(AiJob job, AiPointBalanceDto? balance = null)
        {
            return new AiChargeMetadataDto(
                job.PointCost,
                job.ChargeState,
                job.ChargedPoints,
                job.ChargeReason,
                job.ChargedAt,
                job.IsRepeatAttempt,
                job.RepeatIntent,
                job.IsRepeatAttempt && job.ConfirmationAcceptedAt == null,
                balance
            );
        }

        public async Task<Result<List<AiPointTransactionDto>>> GetHistoryAsync(
            Guid lawyerId,
            DateTime? from,
            DateTime? to,
            Guid? caseId,
            string? workflowType,
            AiPointTransactionType? transactionType,
            CancellationToken ct, int pageNumber = 1)
        {
            var query = _db.AiPointTransactions
                .AsNoTracking()
                .Where(t => t.LawyerId == lawyerId);

            if (from.HasValue) query = query.Where(t => t.CreatedAt >= from.Value);
            if (to.HasValue) query = query.Where(t => t.CreatedAt <= to.Value);
            if (caseId.HasValue) query = query.Where(t => t.CaseId == caseId.Value);
            if (!string.IsNullOrWhiteSpace(workflowType)) query = query.Where(t => t.WorkflowType == workflowType);
            if (transactionType.HasValue) query = query.Where(t => t.TransactionType == transactionType.Value);

            const int pageSize = 100;
            if (pageNumber < 1 || pageNumber > int.MaxValue / pageSize)
                return Result<List<AiPointTransactionDto>>.Error(HttpStatusCode.BadRequest, "رقم الصفحة غير صالح.");

            var items = await query
                .OrderByDescending(t => t.CreatedAt).ThenByDescending(t => t.Id)
                .Skip((pageNumber - 1) * pageSize)
                .Take(pageSize + 1)
                .Select(t => new AiPointTransactionDto(
                    t.Id,
                    t.CreatedAt,
                    t.CaseId,
                    t.WorkflowType,
                    t.WorkflowRunId,
                    t.StepType,
                    t.TransactionType,
                    t.Points,
                    t.BalanceBefore,
                    t.BalanceAfter,
                    t.ReasonCode,
                    t.MessageAr))
                .ToListAsync(ct);

            var hasNext = items.Count > pageSize;
            if (hasNext) items.RemoveAt(pageSize);
            return Result<List<AiPointTransactionDto>>.Success(items,
                meta: new Dictionary<string, object> { ["hasNextPage"] = hasNext });
        }

        private async Task<LawyerSubscription?> GetActiveSubscriptionAsync(Guid lawyerId, CancellationToken ct)
        {
            return await _db.LawyerSubscriptions
                .Include(s => s.Subscription)
                .Where(s => s.LawyerId == lawyerId && s.IsActive && s.Subscription.Product != "Office")
                .OrderByDescending(s => s.StartDate)
                .FirstOrDefaultAsync(ct);
        }

        private async Task AddTransactionAsync(
            LawyerSubscription subscription,
            AiJob job,
            AiPointTransactionType transactionType,
            int points,
            AiPointReasonCode reasonCode,
            string messageAr,
            CancellationToken ct)
        {
            var exists = await _db.AiPointTransactions
                .AnyAsync(t => t.AiJobId == job.Id && t.TransactionType == transactionType && t.ReasonCode == reasonCode, ct);
            if (exists) return;

            _db.AiPointTransactions.Add(new AiPointTransaction
            {
                LawyerId = subscription.LawyerId,
                LawyerSubscriptionId = subscription.Id,
                AiJobId = job.Id,
                CaseId = job.CaseId,
                WorkflowType = job.WorkflowType,
                WorkflowRunId = job.RunId,
                StepType = job.StepType,
                TransactionType = transactionType,
                Points = points,
                BalanceBefore = subscription.UsedAiRequests,
                BalanceAfter = subscription.UsedAiRequests,
                ReasonCode = reasonCode,
                MessageAr = messageAr
            });
        }

        private void AddHoldTransaction(LawyerSubscription subscription, AiJob job, int points, int balanceBefore)
        {
            _db.AiPointTransactions.Add(new AiPointTransaction
            {
                LawyerId = subscription.LawyerId,
                LawyerSubscriptionId = subscription.Id,
                AiJobId = job.Id,
                CaseId = job.CaseId,
                WorkflowType = job.WorkflowType,
                WorkflowRunId = job.RunId,
                StepType = job.StepType,
                TransactionType = AiPointTransactionType.Hold,
                Points = points,
                BalanceBefore = balanceBefore,
                BalanceAfter = subscription.UsedAiRequests,
                ReasonCode = AiPointReasonCode.Success,
                MessageAr = job.ChargeReason ?? string.Empty
            });
        }

        private void AddRestoreTransaction(
            LawyerSubscription subscription,
            AiJob job,
            int balanceBefore,
            AiPointReasonCode reasonCode)
        {
            _db.AiPointTransactions.Add(new AiPointTransaction
            {
                LawyerId = subscription.LawyerId,
                LawyerSubscriptionId = subscription.Id,
                AiJobId = job.Id,
                CaseId = job.CaseId,
                WorkflowType = job.WorkflowType,
                WorkflowRunId = job.RunId,
                StepType = job.StepType,
                TransactionType = AiPointTransactionType.Restore,
                Points = job.PointCost,
                BalanceBefore = balanceBefore,
                BalanceAfter = subscription.UsedAiRequests,
                ReasonCode = reasonCode,
                MessageAr = job.ChargeReason ?? string.Empty
            });
        }

        // The one definition of used points: charged + held - restored. Subscriptions without a ledger are left out.
        internal static async Task<Dictionary<Guid, int>> ReadUsedPointsAsync(
            IQueryable<AiPointTransaction> ledger, IReadOnlyCollection<Guid> subscriptionIds, CancellationToken ct)
        {
            if (subscriptionIds.Count == 0) return new Dictionary<Guid, int>();
            var totals = await ledger
                .AsNoTracking()
                .Where(t => subscriptionIds.Contains(t.LawyerSubscriptionId))
                .GroupBy(t => new { t.LawyerSubscriptionId, t.TransactionType })
                .Select(g => new { g.Key.LawyerSubscriptionId, g.Key.TransactionType, Points = g.Sum(t => t.Points) })
                .ToListAsync(ct);

            return totals.GroupBy(t => t.LawyerSubscriptionId).ToDictionary(g => g.Key, g => Math.Max(0, g.Sum(t => t.TransactionType switch
            {
                AiPointTransactionType.Charge or AiPointTransactionType.Hold => t.Points,
                AiPointTransactionType.Restore => -t.Points,
                _ => 0
            })));
        }

        private async Task SyncUsedRequestsFromTransactionsAsync(LawyerSubscription subscription, CancellationToken ct)
        {
            var used = await ReadUsedPointsAsync(_db.AiPointTransactions, new[] { subscription.Id }, ct);
            if (!used.TryGetValue(subscription.Id, out var syncedUsed)) return;

            if (subscription.UsedAiRequests != syncedUsed)
            {
                subscription.UsedAiRequests = syncedUsed;
                await _db.SaveChangesAsync(ct);
            }
        }

        private async Task<AiPointBalanceDto> ReadBalanceAsync(LawyerSubscription subscription, CancellationToken ct)
        {
            // Only a restore for the same job releases a hold. Older refunds can be unrelated.
            var ledger = _db.AiPointTransactions.Where(t => t.LawyerSubscriptionId == subscription.Id);
            var held = await ledger
                .Where(t => t.TransactionType == AiPointTransactionType.Hold && t.AiJobId != null &&
                    !ledger.Any(r => r.TransactionType == AiPointTransactionType.Restore &&
                        r.AiJobId != null && r.AiJobId == t.AiJobId))
                .SumAsync(t => t.Points, ct);
            var limit = subscription.GetEffectiveAiRequestsLimit();
            var available = Math.Max(0, limit - subscription.UsedAiRequests);
            return new AiPointBalanceDto(
                limit,
                Math.Max(0, subscription.UsedAiRequests - held),
                held,
                available,
                subscription.IsActive && subscription.EndDate >= DateTime.UtcNow,
                available > 0 ? $"رصيدك الحالي {available} نقطة" : "لا توجد نقاط متاحة",
                WorkflowPointCost
            );
        }

        private static string FormatPoints(int points) =>
            points == 1 ? "نقطة واحدة" : $"{points} نقاط";

        private void LogPointDeduction(
            Guid lawyerId,
            Guid subscriptionId,
            Guid? aiJobId,
            Guid? caseId,
            string? workflowType,
            string? workflowRunId,
            AiStepType stepType,
            int points,
            int balanceBefore,
            int balanceAfter,
            string messageAr)
        {
            _logger.LogInformation(
                "AI point deducted. LawyerId={LawyerId} SubscriptionId={SubscriptionId} AiJobId={AiJobId} CaseId={CaseId} WorkflowType={WorkflowType} WorkflowRunId={WorkflowRunId} StepType={StepType} Points={Points} BalanceBefore={BalanceBefore} BalanceAfter={BalanceAfter} Message={Message}",
                lawyerId,
                subscriptionId,
                aiJobId,
                caseId,
                workflowType,
                workflowRunId,
                stepType,
                points,
                balanceBefore,
                balanceAfter,
                messageAr);
        }
    }
}
