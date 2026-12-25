using Hangfire;
using Lawyer.Application.IServices;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;

namespace Lawyer.Application.Services.Workflows;

/// <summary>Deletes the jobs of a workflow that is being started over.</summary>
internal static class WorkflowJobs
{
    internal const string BusyMessage = "تعذّر إلغاء الطلب الجاري ورد نقاطه. انتظر لحظات ثم أعد المحاولة.";

    /// <summary>
    /// Gives held points back, then marks the jobs for deletion. Call it inside a transaction, save and commit,
    /// then call <see cref="Stop"/>. Null means a hold could not be released and nothing may be deleted.
    /// </summary>
    internal static async Task<List<AiJob>?> ReleaseAndDeleteAsync(IUnitOfWork unit, IAiPointAccountingService? points,
        Guid caseId, AiStepType[] steps, CancellationToken ct)
    {
        var jobs = await unit.Repository<AiJob>()
            .WhereTrackedAsync(x => x.CaseId == caseId && steps.Contains(x.StepType), ct);
        if (jobs.Any(x => x.ChargeState == AiChargeState.Held))
        {
            var owner = await unit.Repository<Case>().FirstOrDefaultAsync(x => x.Id == caseId, ct);
            if (points == null || owner == null) return null;
            foreach (var job in jobs.Where(x => x.ChargeState == AiChargeState.Held))
            {
                var released = await points.RestoreHoldAsync(job, owner.LawyerId, AiPointReasonCode.Cancelled,
                    "لم يتم خصم أي نقاط لأنك بدأت المسار من جديد قبل اكتمال الطلب.", ct);
                if (!released.Succeeded) return null;
            }
        }

        // SQL clears the job reference on deletion. Holds, releases and charges stay for reconciliation.
        foreach (var job in jobs) unit.Repository<AiJob>().Delete(job);
        return jobs;
    }

    /// <summary>Stops the deleted jobs. A worker that misses this cannot save: its job row is gone.</summary>
    internal static void Stop(IEnumerable<AiJob> jobs)
    {
        foreach (var job in jobs)
        {
            ActiveWorkflowJobs.Stop(job.Id);
            if (string.IsNullOrWhiteSpace(job.HangfireJobId)) continue;
            try { BackgroundJob.Delete(job.HangfireJobId); }
            catch { /* best effort */ }
        }
    }
}
