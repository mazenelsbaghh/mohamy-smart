using Lawyer.Application.Common.Interface;
using Lawyer.Application.IServices;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Application.Services;

public sealed class OfficeDigest(IApplicationDbContext db, OfficeOperationsService operations, OfficeReports reports,
    OfficeAccess access, IEmailService mail)
{
    public Task<bool> Enabled(Guid owner, CancellationToken ct) =>
        db.OfficeDigestPreferences.AnyAsync(p => p.LawyerId == owner && p.Enabled, ct);

    private IQueryable<ApplicationUser> Eligible(Guid owner) => db.Users.Where(u => u.IsActive && u.Lawyer != null &&
        u.Lawyer.Id == owner && u.Lawyer.IsActive && u.EmailConfirmed && u.Email != null && u.Email != "");

    public async Task<bool> Set(Guid owner, bool enabled, CancellationToken ct)
    {
        if (enabled && !await Eligible(owner).AnyAsync(ct)) return false;
        var setting = await db.OfficeDigestPreferences.SingleOrDefaultAsync(p => p.LawyerId == owner, ct);
        if (setting == null) db.OfficeDigestPreferences.Add(new OfficeDigestPreference {LawyerId = owner, Enabled = enabled});
        else setting.Enabled = enabled;
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task Send(DateTimeOffset now, CancellationToken ct)
    {
        var day = OfficeDates.Day(now);
        var owners = await db.OfficeDigestPreferences.Where(p => p.Enabled && (p.LastDay == null || p.LastDay < day))
            .Select(p => p.LawyerId).ToListAsync(ct);
        foreach (var owner in owners)
        {
            if (!(await access.Status(owner,ct)).CanWrite) continue;
            var user = await Eligible(owner).Select(u => new {u.Email,u.Id}).SingleOrDefaultAsync(ct);
            if (user == null) continue;
            var due = await operations.DueCount(owner, now, ct);
            var agenda = await reports.Alerts(owner, now, due, ct);
            var today = agenda.Next.HasValue && OfficeDates.Day(agenda.Next.Value) == day;
            if (!today && due == 0 && agenda.Tomorrow == 0) continue;
            var setting = await db.OfficeDigestPreferences.SingleOrDefaultAsync(p =>
                p.LawyerId == owner && p.Enabled && (p.LastDay == null || p.LastDay < day),ct);
            if (setting == null) continue;
            // Claim the day before sending so parallel workers cannot send the same reminder twice.
            setting.LastDay = day;
            try { await db.SaveChangesAsync(ct); }
            catch (DbUpdateConcurrencyException) { return; }
            var next = today ? $"أقرب موعد اليوم الساعة {TimeZoneInfo.ConvertTime(agenda.Next!.Value, OfficeDates.Cairo):HH:mm} بتوقيت القاهرة." : "";
            await mail.SendEmailAsync(user.Email!, "متابعة المكتب · تذكير اليوم",
                $"<div dir='rtl'>{next} بنود مستحقة حتى اليوم {due} · مواعيد الغد {agenda.Tomorrow}. افتح يوم المكتب لمراجعة التفاصيل.</div>",
                "OfficeReminder", $"{owner:N}-{day:yyyyMMdd}", user.Id, cancellationToken:ct);
        }
    }

    public Task Run(CancellationToken ct) => Send(DateTimeOffset.UtcNow,ct);
}
