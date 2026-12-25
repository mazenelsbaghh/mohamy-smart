using Lawyer.Core.Dtos.Analytics;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Infrastructure.Repositories;

public partial class AnalyticsRepository(AppDbContext context) : IAnalyticsRepository
{
    private readonly AppDbContext _context = context;
    private IQueryable<Payment> Successful => _context.Payments.AsNoTracking()
        .Where(p => p.Status == PaymentStatus.Success && p.Amount > 0);

    public async Task<FinancialMetricsDto> GetFinancialMetricsAsync()
    {
        var now = DateTime.UtcNow;
        var egp = Successful.Where(p => p.Currency == "EGP");
        var revenue = await egp.SumAsync(p => p.Amount);
        var payers = await egp.Select(p => p.LawyerId).Distinct().CountAsync();
        var monthly = (await MonthlyValues(now)).Values.Sum();
        return new()
        {
            TotalRevenue = revenue,
            MonthlyRecurringRevenue = decimal.Round(monthly, 2),
            TotalRefunds = await _context.Payments.Where(p => p.Status == PaymentStatus.Refunded && p.Currency == "EGP")
                .SumAsync(p => p.Amount),
            AverageRevenuePerUser = payers == 0 ? 0 : revenue / payers
        };
    }

    private async Task<Dictionary<Guid, decimal>> MonthlyValues(DateTime now)
    {
        // No historical foreign key from a subscription to a receipt. Estimate from
        // the actual coverage period and the current monthly/annual catalogue.
        var day = Subscription.BillingDay(now);
        var active = await Paid.Where(s => s.IsActive && s.StartDate <= now && s.EndDate > now)
            .Select(s => new { s.LawyerId, s.StartDate, s.EndDate, Price = s.Subscription.PriceChangeDay <= day ? s.Subscription.NextPrice ?? s.Subscription.Price : s.Subscription.Price,
                YearlyPrice = s.Subscription.PriceChangeDay <= day ? s.Subscription.NextYearlyPrice ?? s.Subscription.YearlyPrice : s.Subscription.YearlyPrice,
                s.Subscription.YearlyDurationDays, s.Subscription.DurationDays }).ToListAsync();
        return active.GroupBy(s => s.LawyerId).ToDictionary(g => g.Key, g => decimal.Round(g.Sum(s =>
        {
            var duration = (s.EndDate - s.StartDate).TotalDays;
            if (s.YearlyPrice is > 0 && Math.Abs(duration - (s.YearlyDurationDays ?? 365)) < 1)
                return s.YearlyPrice.Value / 12;
            if (s.DurationDays >= 360) return s.Price / 12;
            return s.Price;
        }), 2));
    }

    public async Task<SubscriptionLifecycleDto> GetSubscriptionMetricsAsync()
    {
        var groups = await SalesGroups();
        return new()
        {
            TotalNewSubscribers = groups["new"].Count,
            Renewals = groups["repeat"].Count,
            Upgrades = groups["upgrade"].Count,
            OneMonthChurners = groups["expired"].Count,
            Refunds = groups["refund"].Count
        };
    }

    private async Task<Dictionary<string, HashSet<Guid>>> SalesGroups()
    {
        var today = Day(DateTime.UtcNow);
        var from = Start(today.AddDays(-30));
        var until = Start(today);
        var recent = Successful.Where(p => p.Created >= from && p.Created < until);
        var first = Successful.GroupBy(p => p.LawyerId).Select(g => new { Id = g.Key, Date = g.Min(p => p.Created) });
        // Distinguish repeat purchases of the same plan from changes to a higher priced one.
        var transactions = await recent.Select(p => new
        {
            p.LawyerId, p.SubscriptionId, p.Amount, p.BillingCycle, p.Currency,
            Previous = Successful.Where(t => t.LawyerId == p.LawyerId && t.Created < p.Created)
                .OrderByDescending(t => t.Created).ThenByDescending(t => t.Id)
                .Select(t => new { t.SubscriptionId, t.Amount, t.BillingCycle, t.Currency }).FirstOrDefault()
        }).ToListAsync();
        return new()
        {
            ["new"] = await first.Where(x => x.Date >= from && x.Date < until).Select(x => x.Id).ToHashSetAsync(),
            ["repeat"] = transactions.Where(t => t.Previous?.SubscriptionId == t.SubscriptionId)
                .Select(t => t.LawyerId).ToHashSet(),
            ["upgrade"] = transactions.Where(t => t.Previous is { } prior && t.SubscriptionId != prior.SubscriptionId
                && t.Currency == prior.Currency && Monthly(t.Amount, t.BillingCycle) > Monthly(prior.Amount, prior.BillingCycle))
                .Select(t => t.LawyerId).ToHashSet(),
            ["expired"] = await Paid.GroupBy(s => s.LawyerId)
                .Where(g => g.Max(s => s.EndDate) >= from && g.Max(s => s.EndDate) < until)
                .Select(g => g.Key).ToHashSetAsync(),
            ["refund"] = await _context.Payments.Where(p => p.Status == PaymentStatus.Refunded
                    && p.Created >= from && p.Created < until).Select(p => p.LawyerId).Distinct().ToHashSetAsync()
        };
    }

    public async Task<MetricPageDto> GetPeopleAsync(string metric, int page, CancellationToken ct)
    {
        const int size = 20;
        var now = DateTime.UtcNow;
        var activity = metric is "active" or "quiet" or "today" or "power";
        Dictionary<Guid, decimal> values;
        if (activity)
        {
            var counts = await Activity(Start(Day(now).AddDays(metric == "today" ? 0 : -29)), now);
            values = counts.Where(kv => metric switch
            {
                "quiet" => kv.Value == 0, "power" => kv.Value >= 20, _ => kv.Value > 0
            }).ToDictionary(kv => kv.Key, kv => (decimal)kv.Value);
        }
        else if (metric == "monthly") values = await MonthlyValues(now);
        else if (metric is "revenue" or "refunded")
        {
            var payments = metric == "revenue" ? Successful : _context.Payments.Where(p => p.Status == PaymentStatus.Refunded);
            values = await payments.Where(p => p.Currency == "EGP").GroupBy(p => p.LawyerId)
                .Select(g => new { Id = g.Key, Amount = g.Sum(p => p.Amount) })
                .ToDictionaryAsync(r => r.Id, r => r.Amount, ct);
        }
        else values = (await SalesGroups())[metric].ToDictionary(id => id, _ => 1m);

        var ids = values.OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key)
            .Skip((page - 1) * size).Take(size).Select(kv => kv.Key).ToArray();
        // Admin totals include disabled accounts. Resolve the same IDs after paging.
        var lawyers = await _context.Set<Core.Models.Lawyer>().IgnoreQueryFilters()
            .Where(l => ids.Contains(activity ? l.ApplicationUserId : l.Id))
            .Select(l => new { l.Id, l.ApplicationUserId, l.ApplicationUser.FullName }).ToListAsync(ct);
        var items = lawyers.Select(l => new MetricPersonDto(l.ApplicationUserId, l.FullName,
            values[activity ? l.ApplicationUserId : l.Id])).OrderByDescending(x => x.Value).ThenBy(x => x.Name).ToList();
        return new(items, values.Count, page, values.Values.Sum());
    }

    private static decimal Monthly(decimal amount, string cycle) => cycle == "yearly" ? amount / 12 : amount;

    // Limit reads to the reporting window and aggregate per user in SQL. OfficeActivity
    // already records case edits, so count case creations separately only from Cases.
    private async Task<Dictionary<Guid, int>> Activity(DateTime from, DateTime until)
    {
        var lawyers = await _context.Set<Core.Models.Lawyer>().Select(l => new { l.Id, l.ApplicationUserId }).ToListAsync();
        var users = lawyers.ToDictionary(l => l.Id, l => l.ApplicationUserId);
        var totals = lawyers.ToDictionary(l => l.ApplicationUserId, _ => 0);
        var cases = await _context.Cases.Where(c => c.Created >= from && c.Created < until)
            .GroupBy(c => c.LawyerId).Select(g => new { Id = g.Key, Count = g.Count() }).ToListAsync();
        var ai = await _context.AiUsageRecords.Where(a => a.CreatedAt >= from && a.CreatedAt < until)
            .GroupBy(a => a.LawyerId).Select(g => new { Id = g.Key, Count = g.Count() }).ToListAsync();
        var actions = await _context.OfficeActivities.Where(a => a.OccurredAt >= new DateTimeOffset(from)
                && a.OccurredAt < new DateTimeOffset(until) && !(a.Resource == "قضية" && a.Operation == "إضافة"))
            .GroupBy(a => a.ActorId).Select(g => new { Id = g.Key, Count = g.Count() }).ToListAsync();
        foreach (var row in cases.Concat(ai).Concat(actions))
        {
            var user = users.GetValueOrDefault(row.Id, row.Id);
            if (totals.ContainsKey(user)) totals[user] += row.Count;
        }
        return totals;
    }

    public async Task<UserEngagementDto> GetEngagementMetricsAsync()
    {
        var now = DateTime.UtcNow;
        var today = Day(now);
        var daily = await Activity(Start(today), now);
        var monthly = await Activity(Start(today.AddDays(-29)), now);
        return new()
        {
            DailyActiveUsers = daily.Values.Count(n => n > 0),
            MonthlyActiveUsers = monthly.Values.Count(n => n > 0),
            DormantUsers = monthly.Values.Count(n => n == 0),
            PowerUsersCount = monthly.Values.Count(n => n >= 20)
        };
    }

    public async Task<List<CohortDataDto>> GetCohortAnalysisAsync()
    {
        var today = Day(DateTime.UtcNow);
        var current = new DateOnly(today.Year, today.Month, 1);
        var from = Start(current.AddMonths(-6));
        var until = Start(current);
        var observedUntil = DateTime.UtcNow;
        var users = await _context.Set<Core.Models.Lawyer>().Where(l => l.Created >= from && l.Created < until)
            .Select(l => new { l.ApplicationUserId, l.Created,
                Used = _context.Cases.Any(c => c.LawyerId == l.Id && c.Created >= l.Created && c.Created < l.Created.AddDays(30)),
                Paid = Successful.Any(p => p.LawyerId == l.Id && p.Created >= l.Created && p.Created < l.Created.AddDays(30))
            }).ToListAsync();
        var months = new Dictionary<DateOnly, HashSet<Guid>>();
        var results = new List<CohortDataDto>();
        foreach (var cohort in users.GroupBy(l => Day(l.Created).AddDays(1 - Day(l.Created).Day)).OrderByDescending(g => g.Key))
        {
            var row = new CohortDataDto { CohortMonth = cohort.Key.ToString("yyyy-MM"), TotalUsers = cohort.Count() };
            if (cohort.All(l => l.Created.AddDays(30) <= observedUntil))
            {
                row.FirstCases = cohort.Count(l => l.Used);
                row.FirstPayments = cohort.Count(l => l.Paid);
            }
            for (var i = 1; i <= 3 && cohort.Key.AddMonths(i) < current; i++)
            {
                var month = cohort.Key.AddMonths(i);
                if (!months.TryGetValue(month, out var active))
                {
                    var counts = await Activity(Start(month), Start(month.AddMonths(1)));
                    active = months[month] = counts.Where(kv => kv.Value > 0).Select(kv => kv.Key).ToHashSet();
                }
                row.RetentionRates[$"الشهر {i}"] = Math.Round(100d * cohort.Count(l => active.Contains(l.ApplicationUserId)) / row.TotalUsers, 1);
            }
            results.Add(row);
        }
        return results;
    }
}
