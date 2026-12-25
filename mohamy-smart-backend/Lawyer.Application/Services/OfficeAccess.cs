using Lawyer.Application.Common.Interface;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Application.Services;

public record OfficeEntitlement(bool Required, bool CanWrite, bool Included, DateTime? AiUntil,
    DateTime? OfficeUntil, string? Plan);

public sealed class OfficeAccess(IApplicationDbContext db)
{
    public Task<bool> Required(CancellationToken ct) => db.OfficePolicies.AnyAsync(p => p.Id == 1 && p.RequireSubscription, ct);

    public async Task<bool> Configure(bool required, CancellationToken ct)
    {
        if (required && !await db.Subscriptions.AnyAsync(s => s.Product == "Office" && s.IsActive && s.Price > 0, ct))
            return false;
        var policy = await db.OfficePolicies.SingleOrDefaultAsync(p => p.Id == 1, ct);
        if (policy == null) db.OfficePolicies.Add(new OfficePolicy { RequireSubscription = required });
        else policy.RequireSubscription = required;
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<OfficeEntitlement> Status(Guid owner, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var active = await db.LawyerSubscriptions.Where(s => s.LawyerId == owner && s.IsActive &&
            s.StartDate <= now && s.EndDate > now).OrderByDescending(s => s.EndDate)
            .Select(s => new { s.Subscription.Product, s.Subscription.Name, s.EndDate }).ToListAsync(ct);
        var ai = active.FirstOrDefault(s => s.Product == "AI");
        var office = active.FirstOrDefault(s => s.Product == "Office");
        var required = await Required(ct);
        static DateTime? Utc(DateTime? time) => time.HasValue ? DateTime.SpecifyKind(time.Value, DateTimeKind.Utc) : null;
        return new(required, !required || ai != null || office != null, ai != null,
            Utc(ai?.EndDate), Utc(office?.EndDate), office?.Name);
    }
}
