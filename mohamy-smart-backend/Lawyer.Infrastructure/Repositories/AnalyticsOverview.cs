using Lawyer.Application.Common;
using Lawyer.Core.Dtos.Analytics;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Infrastructure.Repositories;

public partial class AnalyticsRepository
{
    private static readonly TimeZoneInfo Cairo = TimeZoneInfo.FindSystemTimeZoneById("Africa/Cairo");
    private static DateOnly Day(DateTime utc)
        => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), Cairo));

    private static DateTime Start(DateOnly day)
    {
        var local = day.ToDateTime(TimeOnly.MinValue);
        return TimeZoneInfo.ConvertTimeToUtc(Cairo.IsInvalidTime(local) ? local.AddHours(1) : local, Cairo);
    }

    private IQueryable<LawyerSubscription> Paid => _context.LawyerSubscriptions.AsNoTracking()
        .Where(s => s.Subscription.Price > 0 && s.Subscription.Name != SubscriptionPlanClassifier.TrialPlanName
            && s.Subscription.Name != SubscriptionPlanClassifier.LegacyTrialPlanName);

    private IQueryable<LawyerSubscription> CandidateSubscriptions(DateTime now)
        => _context.LawyerSubscriptions.AsNoTracking().Where(s => s.IsActive && s.Lawyer.IsActive
            && s.Lawyer.ApplicationUser.IsActive && s.StartDate <= now && s.EndDate > now);

    private IQueryable<LawyerSubscription> Expiring(DateTime now)
        => CandidateSubscriptions(now).Where(s => s.EndDate <= now.AddHours(72)
            && s.Subscription.Price > 0 && s.Subscription.Name != SubscriptionPlanClassifier.TrialPlanName
            && s.Subscription.Name != SubscriptionPlanClassifier.LegacyTrialPlanName
            && !Paid.Any(p => p.LawyerId == s.LawyerId && p.IsActive && p.EndDate > s.EndDate));

    private IQueryable<LawyerSubscription> Trials(DateTime now)
        => CandidateSubscriptions(now).Where(s => s.StartDate <= now.AddHours(-48)
            && (s.Subscription.Price <= 0 || s.Subscription.Name == SubscriptionPlanClassifier.TrialPlanName
                || s.Subscription.Name == SubscriptionPlanClassifier.LegacyTrialPlanName)
            && !Paid.Any(p => p.LawyerId == s.LawyerId && p.IsActive && p.EndDate > now)
            && !_context.Cases.Any(c => c.LawyerId == s.LawyerId));

    // A paid office with previous activity but no recorded work in the last two weeks.
    private IQueryable<LawyerSubscription> QuietOffices(DateTime now)
    {
        var since = now.AddDays(-14);
        var sinceOffset = Utc(since);
        return CandidateSubscriptions(now).Where(s => s.StartDate <= since && s.EndDate > now.AddHours(72)
            && s.Subscription.Price > 0 && s.Subscription.Name != SubscriptionPlanClassifier.TrialPlanName
            && s.Subscription.Name != SubscriptionPlanClassifier.LegacyTrialPlanName
            && (_context.Cases.Any(c => c.LawyerId == s.LawyerId && c.Created < since)
                || _context.AiUsageRecords.Any(a => (a.LawyerId == s.LawyerId || a.LawyerId == s.Lawyer.ApplicationUserId) && a.CreatedAt < since)
                || _context.OfficeActivities.Any(a => a.ActorId == s.Lawyer.ApplicationUserId && a.OccurredAt < sinceOffset))
            && !_context.Cases.Any(c => c.LawyerId == s.LawyerId && c.Created >= since)
            && !_context.AiUsageRecords.Any(a => (a.LawyerId == s.LawyerId || a.LawyerId == s.Lawyer.ApplicationUserId) && a.CreatedAt >= since)
            && !_context.OfficeActivities.Any(a => a.ActorId == s.Lawyer.ApplicationUserId && a.OccurredAt >= sinceOffset));
    }

    public async Task<bool> ChangeFollowUpAsync(FollowUpChange change, Guid adminId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var eligible = change.Reason switch
        {
            "payment" => await _context.Payments.AnyAsync(p => p.Id == change.SourceId && p.Status == PaymentStatus.NeedsReview, ct),
            "expiry" => await Expiring(now).AnyAsync(s => s.Id == change.SourceId, ct),
            "trial" => await Trials(now).AnyAsync(s => s.Id == change.SourceId, ct),
            "quiet" => await QuietOffices(now).AnyAsync(s => s.Id == change.SourceId, ct),
            _ => false
        };
        if (!eligible) return false;
        var stream = _context.AdminFollowUpEvents.AsNoTracking()
            .Where(e => e.SourceId == change.SourceId && e.Reason == change.Reason);
        var last = await stream.OrderByDescending(e => e.Revision).FirstOrDefaultAsync(ct);
        if (change.Revision != (last?.Revision ?? 0) || change.Done == (last?.Done ?? false)) return false;
        var entry = new AdminFollowUpEvent
        {
            SourceId = change.SourceId, Reason = change.Reason, Revision = change.Revision + 1,
            Done = change.Done, AdminId = adminId, ChangedAt = DateTimeOffset.UtcNow
        };
        _context.AdminFollowUpEvents.Add(entry);
        try { await _context.SaveChangesAsync(ct); }
        catch (DbUpdateException)
        {
            _context.Entry(entry).State = EntityState.Detached;
            if (await stream.AnyAsync(e => e.Revision == entry.Revision, ct)) return false;
            throw;
        }
        return true;
    }

    public async Task<OverviewDto> GetOverviewAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var rows = new List<FollowUpDto>();
        foreach (var payment in await _context.Payments.AsNoTracking()
            .Where(p => p.Status == PaymentStatus.NeedsReview).OrderBy(p => p.Created)
            .Select(p => new { p.Id, p.Lawyer.ApplicationUserId, p.Lawyer.ApplicationUser.FullName,
                p.Created, p.Amount, p.Currency, p.TransactionId }).ToListAsync(ct))
            rows.Add(new(payment.Id, payment.ApplicationUserId, payment.FullName, "payment",
                $"{payment.Amount:N2} {payment.Currency} · {payment.TransactionId}", Utc(payment.Created), 0, []));

        foreach (var s in await Expiring(now).OrderBy(s => s.EndDate)
            .Select(s => new { s.Id, s.Lawyer.ApplicationUserId, s.Lawyer.ApplicationUser.FullName,
                s.Subscription.Name, s.EndDate }).ToListAsync(ct))
            rows.Add(new(s.Id, s.ApplicationUserId, s.FullName, "expiry", s.Name, Utc(s.EndDate), 0, []));

        foreach (var s in await Trials(now).OrderBy(s => s.StartDate)
            .Select(s => new { s.Id, s.Lawyer.ApplicationUserId, s.Lawyer.ApplicationUser.FullName,
                s.Subscription.Name, s.StartDate }).ToListAsync(ct))
            rows.Add(new(s.Id, s.ApplicationUserId, s.FullName, "trial", s.Name, Utc(s.StartDate), 0, []));

        foreach (var s in await QuietOffices(now).OrderBy(s => s.EndDate)
            .Select(s => new { s.Id, s.Lawyer.ApplicationUserId, s.Lawyer.ApplicationUser.FullName,
                s.Subscription.Name, s.EndDate }).ToListAsync(ct))
            rows.Add(new(s.Id, s.ApplicationUserId, s.FullName, "quiet", s.Name, Utc(s.EndDate), 0, []));

        var ids = rows.Select(r => r.SourceId).ToArray();
        if (ids.Length != 0)
        {
            var events = await _context.AdminFollowUpEvents.AsNoTracking().Where(e => ids.Contains(e.SourceId))
                .OrderByDescending(e => e.Revision)
                .Select(e => new { e.SourceId, e.Reason, e.ChangedAt, e.Done, e.Revision,
                    Admin = _context.Users.Where(u => u.Id == e.AdminId).Select(u => u.FullName).FirstOrDefault() })
                .ToListAsync(ct);
            var history = events.ToLookup(e => (e.SourceId, e.Reason));
            rows = rows.Select(row =>
            {
                var items = history[(row.SourceId, row.Reason)];
                return row with { Revision = items.FirstOrDefault()?.Revision ?? 0,
                    History = items.Select(e => new FollowUpEventDto(e.ChangedAt, e.Admin ?? "مسؤول سابق", e.Done)).ToList() };
            }).ToList();
        }
        return new(now, rows, await DailyTotalsAsync(Day(now), ct));
    }

    private static DateTimeOffset Utc(DateTime value) => new(DateTime.SpecifyKind(value, DateTimeKind.Utc));

    private async Task<List<DailyTotalsDto>> DailyTotalsAsync(DateOnly today, CancellationToken ct)
    {
        var from = Start(today.AddDays(-60));
        var until = Start(today);
        // Group UTC hours in SQL. Cairo's offset changes by whole hours.
        var payments = await _context.Payments.Where(p => p.Created >= from && p.Created < until
                && (p.Status == PaymentStatus.Success || p.Status == PaymentStatus.NeedsReview))
            .GroupBy(p => new { p.Created.Date, p.Created.Hour })
            .Select(g => new { g.Key.Date, g.Key.Hour,
                Amount = g.Sum(p => p.Status == PaymentStatus.Success && p.Currency == "EGP" ? p.Amount : 0),
                Reviews = g.Count(p => p.Status == PaymentStatus.NeedsReview) }).ToListAsync(ct);
        var byDay = payments.ToLookup(x => Day(x.Date.AddHours(x.Hour)));
        var firstCases = await _context.Cases.GroupBy(c => c.LawyerId).Select(g => g.Min(c => c.Created))
            .Where(d => d >= from && d < until).ToListAsync(ct);
        var firstPayments = await _context.Payments.Where(p => p.Status == PaymentStatus.Success && p.Amount > 0)
            .GroupBy(p => p.LawyerId).Select(g => g.Min(p => p.Created))
            .Where(d => d >= from && d < until).ToListAsync(ct);
        var cases = firstCases.ToLookup(Day);
        var payers = firstPayments.ToLookup(Day);
        return Enumerable.Range(-60, 60).Select(i => today.AddDays(i))
            .Select(d => new DailyTotalsDto(d, byDay[d].Sum(p => p.Amount), cases[d].Count(), payers[d].Count(),
                byDay[d].Sum(p => p.Reviews))).ToList();
    }
}
