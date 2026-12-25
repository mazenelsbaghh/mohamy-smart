using Lawyer.Application.Common.Interface;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using System.Net;
using Lawyer.Application.IServices;
using System.Text.Json;

namespace Lawyer.Application.Services.Workflows;

public sealed class WorkflowRunner(IApplicationDbContext db, WorkflowPlan plan, AiJobService jobs, IEmailService email)
{
    private readonly DbContext context = (DbContext)db;

    public static void AcceptReview(WorkflowExecution run, string json)
    {
        var report = WorkflowReview.Read(json);
        var questions = WorkflowReview.Questions(report);
        run.Report = JsonSerializer.Serialize(report with { Findings = questions }, Common.JsonOptions.Serialize);
        run.Failures = 0;
        run.Decisions = questions.Length == 0 ? "[]" : null;
        if (questions.Length > 0)
            run.Transition(ExecutionState.Review, $"أجب عن {questions.Length} ملاحظة لاستكمال المسار.");
        else if (run.Step == WorkflowReview.LegacyReview)
            run.Transition(ExecutionState.Completed);
        else if (run.State != ExecutionState.Paused)
            run.Transition(ExecutionState.Running);
    }

    private async Task FinishAsync(WorkflowExecution run, CancellationToken ct)
    {
        run.FinishedAt = DateTime.UtcNow;
        run.Transition(ExecutionState.Completed, "المسودة جاهزة.");
        await db.SaveChangesAsync(ct);
        if (!run.EmailRequested || run.EmailSent) return;
        var address = await db.Cases.Where(x => x.Id == run.CaseId && x.Lawyer.ApplicationUser.EmailConfirmed)
            .Select(x => x.Lawyer.ApplicationUser.Email).SingleOrDefaultAsync(ct);
        if (!string.IsNullOrWhiteSpace(address))
            run.EmailSent = await email.SendEmailAsync(address, "اكتمل التشغيل في محامي سمارت",
                "افتح حسابك وانتقل إلى المسارات للاطلاع على النتيجة.", "WorkflowReady", run.Id.ToString(), run.UserId, cancellationToken: ct);
        if (!run.EmailSent) run.Message += " تعذّر إرسال الإشعار. تأكّد من بريدك المسجّل.";
        await db.SaveChangesAsync(ct);
    }

    public async Task TickAsync(Guid id, CancellationToken ct)
    {
        var run = await context.Set<WorkflowExecution>().Include(x => x.Case).ThenInclude(x => x.Lawyer)
            .SingleOrDefaultAsync(x => x.Id == id && !x.Archived && x.DueAt <= DateTime.UtcNow, ct);
        if (run == null) return;
        var running = run.State is ExecutionState.Running or ExecutionState.WaitingForPoints;
        var pending = await db.AiJobs.Where(j => j.Id == run.JobId || j.Id == run.ParallelJobId).ToListAsync(ct);
        if (pending.Count != (run.JobId.HasValue ? 1 : 0) + (run.ParallelJobId.HasValue ? 1 : 0))
        {
            run.Transition(ExecutionState.Cancelled, "تم تغيير نسخة المسار.");
            run.JobId = run.ParallelJobId = null;
            run.PendingInput = run.ParallelInput = null;
            await db.SaveChangesAsync(ct);
            return;
        }
        foreach (var current in pending)
        {
            var extra = current.Id == run.ParallelJobId;
            if (current.Status is AiJobStatus.Queued or AiJobStatus.Processing)
            {
                var input = extra ? run.ParallelInput : run.PendingInput;
                if (current.Status == AiJobStatus.Queued && current.HangfireJobId == null &&
                    current.CreatedAt < DateTime.UtcNow.AddMinutes(-1) && input != null)
                {
                    run.DueAt = DateTime.UtcNow.AddMinutes(1);
                    await db.SaveChangesAsync(ct);
                    await jobs.EnqueueJobAsync(current, input, ct);
                    return;
                }
                continue;
            }
            if (extra) { run.ParallelJobId = null; run.ParallelInput = null; }
            else { run.JobId = null; run.PendingInput = null; }
            run.UpdatedAt = DateTime.UtcNow;
            if (current.Status == AiJobStatus.Completed && current.ChargeState == AiChargeState.Charged)
            {
                run.Points += current.ChargedPoints;
                if (current.StepType == AiStepType.WorkflowReview)
                {
                    AcceptReview(run, current.ResultJson!);
                    if (run.State == ExecutionState.Completed) await FinishAsync(run, ct);
                    else await db.SaveChangesAsync(ct);
                    return;
                }
                if (current.StepType != AiStepType.AnalysisDefense) run.Failures = 0;
            }
            else if (running)
            {
                run.AttemptsFailed++;
                if (current.Status == AiJobStatus.Failed && ++run.Failures <= 2)
                    run.Transition(ExecutionState.Running, "تعذّر التوليد. سنعيد المحاولة تلقائيًا.", run.Failures == 1 ? 12 : 40);
                else
                    run.Transition(ExecutionState.Failed, current.ErrorMessage ?? "راجع النسخة قبل استئناف التشغيل.");
                await db.SaveChangesAsync(ct);
                return;
            }
            await db.SaveChangesAsync(ct);
        }
        if (run.JobId == null && run.ParallelJobId != null)
        {
            run.JobId = run.ParallelJobId;
            run.PendingInput = run.ParallelInput;
            run.ParallelJobId = null;
            run.ParallelInput = null;
            await db.SaveChangesAsync(ct);
        }
        var parallel = run.JobId.HasValue;
        if (run.ParallelJobId.HasValue || (parallel && (run.Workflow != WorkflowPlan.Defense || run.Step != 3))) return;
        if (!running) return;
        if (run.Case.Lawyer.ApplicationUserId != run.UserId || !run.Case.IsActive)
        {
            run.Transition(ExecutionState.Cancelled, "لم تعد القضية متاحة.");
            await db.SaveChangesAsync(ct);
            return;
        }

        var skip = pending.Find(x => x.Id == run.JobId)?.RunId;
        var request = await plan.NextAsync(run, ct, skip);
        if (parallel && request?.StepType != AiStepType.AnalysisDefense)
        {
            await db.SaveChangesAsync(ct);
            return;
        }
        if (request == null)
        {
            if (run.State is ExecutionState.Running or ExecutionState.WaitingForPoints)
                await FinishAsync(run, ct);
            else await db.SaveChangesAsync(ct);
            return;
        }

        // Guard against charging a second time if a provider returned no usable persisted output.
        var previous = await db.AiJobs.AsNoTracking().Where(j => j.CaseId == run.CaseId && j.RunId == request.RunId &&
                j.StepType == request.StepType && j.Status == AiJobStatus.Completed && j.ChargeState == AiChargeState.Charged)
            .OrderByDescending(j => j.CreatedAt).FirstOrDefaultAsync(ct);
        if (previous != null)
        {
            if (request.StepType == AiStepType.WorkflowReview && previous.ResultJson != null)
                AcceptReview(run, previous.ResultJson);
            else
                run.Transition(ExecutionState.Review, "راجع نتيجة المرحلة المحفوظة قبل طلب إعادة التوليد.");
            await db.SaveChangesAsync(ct);
            return;
        }

        if (run.Failures > 0)
            request = request with { RepeatIntent = AiRepeatIntent.RetryAfterFailure, ConfirmationAcceptedAt = run.UpdatedAt };
        var result = await jobs.SubmitCoreAsync(run.CaseId, request, run.UserId.ToString(), ct, run, parallel);
        if (!result.Succeeded)
        {
            // The rolled-back reservation must not leak a tracked job into the next save.
            context.ChangeTracker.Clear();
            var fresh = await context.Set<WorkflowExecution>().SingleAsync(x => x.Id == id, ct);
            if (fresh.Archived || fresh.ParallelJobId != null || (!parallel && fresh.JobId != null) || fresh.State is not (ExecutionState.Running or ExecutionState.WaitingForPoints)) return;
            fresh.Step = run.Step;
            fresh.Analyzed = run.Analyzed;
            fresh.DefenseCount = run.DefenseCount;
            if (result.StatusCode == HttpStatusCode.PaymentRequired)
                fresh.Transition(ExecutionState.WaitingForPoints, "الرصيد غير كافٍ. سيستمر المسار تلقائيًا عند الشحن.", 30);
            else
                fresh.Transition(ExecutionState.Failed, result.Message);
            await db.SaveChangesAsync(ct);
        }
        else if (result.Data!.Id != (parallel ? run.ParallelJobId : run.JobId))
        {
            if (parallel) run.ParallelJobId = result.Data.Id;
            else run.JobId = result.Data.Id;
            run.Transition(ExecutionState.Running);
            await db.SaveChangesAsync(ct);
        }
    }
}

// Only the durable cursor lives here. Provider work remains on the normal Hangfire queue.
// Every tick has its own scope. A competing server loses the row-version check before reserving.
public sealed class WorkflowPump(IServiceScopeFactory scopes, ILogger<WorkflowPump> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(3));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scan = scopes.CreateAsyncScope();
                var db = scan.ServiceProvider.GetRequiredService<IApplicationDbContext>();
                var due = await ((DbContext)db).Set<WorkflowExecution>().AsNoTracking()
                    .Where(x => !x.Archived && x.DueAt <= DateTime.UtcNow &&
                        (x.State == ExecutionState.Running || x.State == ExecutionState.WaitingForPoints || x.JobId != null || x.ParallelJobId != null) &&
                        (x.JobId == null || x.ParallelJobId != null || (x.Workflow == WorkflowPlan.Defense && x.Step == 3) || !db.AiJobs.Any(j => j.Id == x.JobId &&
                            (j.Status == AiJobStatus.Processing || (j.Status == AiJobStatus.Queued && j.HangfireJobId != null)))))
                    .OrderBy(x => x.DueAt).Take(50).Select(x => x.Id).ToListAsync(stoppingToken);
                foreach (var id in due)
                {
                    await using var scope = scopes.CreateAsyncScope();
                    try
                    {
                        await scope.ServiceProvider.GetRequiredService<WorkflowRunner>().TickAsync(id, stoppingToken);
                    }
                    catch (DbUpdateConcurrencyException) { /* Another worker or a user action won. */ }
                    catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
                    {
                        log.LogError(ex, "Workflow tick failed for {Execution}", id);
                        await using var recovery = scopes.CreateAsyncScope();
                        var store = (DbContext)recovery.ServiceProvider.GetRequiredService<IApplicationDbContext>();
                        var run = await store.Set<WorkflowExecution>().FindAsync([id], stoppingToken);
                        if (run is { JobId: null, State: ExecutionState.Running or ExecutionState.WaitingForPoints })
                        {
                            if (++run.Failures >= 3) run.Transition(ExecutionState.Failed, "تعذّر فتح المرحلة التالية. راجع المسار ثم استأنف.");
                            else run.DueAt = DateTime.UtcNow.AddSeconds(10);
                            await store.SaveChangesAsync(stoppingToken);
                        }
                    }
                }
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                log.LogError(ex, "Unable to scan pending workflows");
            }
        }
    }
}
