using Lawyer.Core.Dtos.Analytics;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Infrastructure.Repositories;

public partial class AnalyticsRepository
{
    public async Task<SalesDto> GetSalesAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var today = Day(now);
        var start = Start(today);
        var from = Start(today.AddDays(-29));
        var lawyers = _context.Set<Core.Models.Lawyer>().AsNoTracking();
        var cohort = lawyers.Where(l => l.Created >= from && l.Created <= now);
        var payments = Successful.Where(p => p.Currency == "EGP" && p.Created >= from && p.Created <= now);
        var conversions = await cohort.CountAsync(l =>
            payments.Any(p => p.LawyerId == l.Id && p.Created >= l.Created), ct);
        var trials = _context.LawyerSubscriptions.Where(s => s.StartDate >= from && s.StartDate <= now &&
            s.Subscription.Product == "AI" && (s.Subscription.Price == 0 ||
            s.Subscription.Name == "Free Trial" || s.Subscription.Name == "الباقة التجريبية"));
        var convertedTrials = await trials.Where(s => payments.Any(p => p.LawyerId == s.LawyerId && p.Created >= s.StartDate))
            .Select(s => s.LawyerId).Distinct().CountAsync(ct);
        var active = CandidateSubscriptions(now);
        var officeOnly = await active.Where(s => s.Subscription.Product == "Office" &&
            !active.Any(a => a.LawyerId == s.LawyerId && a.Subscription.Product == "AI"))
            .Select(s => s.LawyerId).Distinct().CountAsync(ct);
        // Count the first retained event across all cases of each lawyer, not the number of files.
        var uploads = await _context.CaseSourceDocuments.GroupBy(d => d.Case.LawyerId)
            .Select(g => g.Min(d => d.CreatedAtUtc)).CountAsync(t => t >= start && t <= now, ct);
        var generated = _context.AiJobs.Where(j => j.Status == AiJobStatus.Completed &&
            (j.StepType == AiStepType.DefenseMemoDraft || j.StepType == AiStepType.StatementOfClaimsDraft ||
             j.StepType == AiStepType.AppealBriefAssembly || j.StepType == AiStepType.AdminComplaintAssembly ||
             j.StepType == AiStepType.RulingAnalysisFeasibilityReport || j.StepType == AiStepType.LegalWarningAssembly ||
             j.StepType == AiStepType.ExecRequestAssembly || j.StepType == AiStepType.LegalContractDraft))
            .Select(j => new { j.Case.LawyerId, At = j.CompletedAt ?? j.CreatedAt });
        var contracts = _context.LegalContracts.Where(c => c.Status == LegalContractStatus.Generated)
            .Select(c => new { c.LawyerId, At = c.CreatedAtUtc });
        var drafts = await generated.Concat(contracts)
            .GroupBy(j => j.LawyerId).Select(g => g.Min(j => j.At))
            .CountAsync(t => t >= start && t <= now, ct);
        var sales = await payments.GroupBy(p => p.SubscriptionId)
            .Select(g => new { Id = g.Key, Buyers = g.Select(p => p.LawyerId).Distinct().Count(), Revenue = g.Sum(p => p.Amount) })
            .ToDictionaryAsync(p => p.Id, ct);
        var charges = await _context.Set<AiPointTransaction>()
            .Where(t => t.CreatedAt >= from && t.CreatedAt <= now && t.TransactionType == AiPointTransactionType.Charge)
            .GroupBy(t => t.LawyerSubscription.SubscriptionId)
            .Select(g => new { Id = g.Key, Total = g.Sum(t => (long)t.Points) }).ToDictionaryAsync(g => g.Id, ct);
        var plans = (await _context.Subscriptions.AsNoTracking().OrderBy(s => s.Id)
            .Select(s => new { s.Id, s.Name, s.Product }).ToListAsync(ct))
            .Select(s => new PlanSalesDto(s.Id, s.Name, s.Product, sales.GetValueOrDefault(s.Id)?.Buyers ?? 0,
                sales.GetValueOrDefault(s.Id)?.Revenue ?? 0, charges.GetValueOrDefault(s.Id)?.Total ?? 0))
            .Where(row => row.Buyers > 0 || row.Points > 0).OrderByDescending(row => row.Revenue).ToList();
        var cost = await _context.AiUsageRecords.Where(a => a.CreatedAt >= from && a.CreatedAt <= now)
            .SumAsync(a => a.EstimatedCostUsd, ct);
        var stalled = await _context.WorkflowExecutions.Where(x => !x.Archived && x.UpdatedAt >= from &&
                x.UpdatedAt < now.AddHours(-24) && (x.State == ExecutionState.WaitingForPoints ||
                x.State == ExecutionState.Paused || x.State == ExecutionState.Failed || x.State == ExecutionState.Review))
            .GroupBy(x => new { x.Workflow, x.Step })
            .Select(g => new { g.Key.Workflow, g.Key.Step, Count = g.Count() })
            .OrderByDescending(g => g.Count).ThenBy(g => g.Workflow).ThenBy(g => g.Step).FirstOrDefaultAsync(ct);
        return new(today.AddDays(-29), today, await cohort.CountAsync(l => l.Created >= start, ct), uploads, drafts,
            await payments.Where(p => p.Created >= start).Select(p => p.LawyerId).Distinct().CountAsync(ct),
            officeOnly, await cohort.CountAsync(ct), conversions, await trials.Select(s => s.LawyerId).Distinct().CountAsync(ct),
            convertedTrials, cost, plans, stalled == null ? null : new(stalled.Workflow, stalled.Step, stalled.Count));
    }
}
