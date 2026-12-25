using Lawyer.Application.Common.Interface;
using Lawyer.Core.Enum;
using Lawyer.Core.Models.Agenda;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Application.Services;

public record LedgerRow(Guid Id, Guid? ClientId, string? ClientName, DateOnly Day, bool Income, decimal Amount,
    string Description, Guid? FeeId, string Channel, string Category, string? VoidReason, Guid? CaseId, Guid? RefundId);
public record OfficeSummary(DateOnly From, DateOnly To, decimal Income, decimal Expense, decimal Collected,
    decimal Outstanding, decimal Overdue, int FinishedTasks, int Appointments, int Contacts, int Received, int Returned);
public record StaleFile(Guid Id, string Title, string Number, DateOnly Last);
public record OfficeDue(Guid Id, Guid ClientId, string ClientName, string Title, DateOnly Day, decimal? Balance);
public record CaseRegisterSummary(decimal Agreed, decimal Paid, int Originals, string? LastContact, DateOnly? ContactDay);
public record OfficeAlerts(int? Count, int Tomorrow, int Soon, DateTimeOffset? Next);

public sealed class OfficeReports(IApplicationDbContext db)
{
    internal static async Task<(decimal Income, decimal Expense, decimal Collected)> Totals(
        IApplicationDbContext db, Guid owner, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var start = from.ToDateTime(TimeOnly.MinValue);
        var end = to.AddDays(1).ToDateTime(TimeOnly.MinValue);
        var clientRows = await db.ClientTransactions
            .Where(t => t.Client.LawyerId == owner && t.IsActive && t.VoidReason == null && t.Category == "General" && t.TransactionDate >= start && t.TransactionDate < end)
            .GroupBy(t => new { t.Type, Fee = t.FeeInstallmentId != null })
            .Select(g => new { g.Key.Type, g.Key.Fee, Amount = g.Sum(t => t.Amount) }).ToListAsync(ct);
        var officeRows = await db.OfficeCashEntries
            .Where(t => t.LawyerId == owner && t.IsActive && t.VoidReason == null && t.Day >= from && t.Day <= to)
            .GroupBy(t => t.Type).Select(g => new { Type = g.Key, Fee = false, Amount = g.Sum(t => t.Amount) }).ToListAsync(ct);
        clientRows.AddRange(officeRows);
        return (clientRows.Where(t => t.Type == TransactionType.Income).Sum(t => t.Amount),
            clientRows.Where(t => t.Type == TransactionType.Expense).Sum(t => t.Amount),
            clientRows.Where(t => t.Type == TransactionType.Income && t.Fee).Sum(t => t.Amount));
    }

    internal static async Task<List<LedgerRow>> Ledger(IApplicationDbContext db, Guid owner, Guid? client, CancellationToken ct)
    {
        var lines = db.ClientTransactions.Where(t => t.Client.LawyerId == owner && t.IsActive);
        if (client.HasValue) lines = lines.Where(t => t.ClientId == client);
        var rows = await lines.OrderByDescending(t => t.Created).Select(t => new LedgerRow(t.Id, t.ClientId,
            t.Client.ClientName, DateOnly.FromDateTime(t.TransactionDate), t.Type == TransactionType.Income, t.Amount,
            t.Description, t.FeeInstallmentId, t.Channel, t.Category, t.VoidReason, t.CaseId, t.RefundId)).ToListAsync(ct);
        if (!client.HasValue)
        {
            var cash = db.OfficeCashEntries.Where(t => t.LawyerId == owner && t.IsActive);
            rows.AddRange(await cash.OrderByDescending(t => t.Created).Select(t => new LedgerRow(t.Id, null, null, t.Day,
                t.Type == TransactionType.Income, t.Amount, t.Description, null, t.Channel, "General", t.VoidReason, t.CaseId, null)).ToListAsync(ct));
        }
        return rows.OrderByDescending(t => t.Day).ToList();
    }

    internal static async Task<List<OfficeDue>> Dues(IApplicationDbContext db, Guid owner, CancellationToken ct)
    {
        var rows = await db.FeeInstallments.Where(x => x.IsActive && x.Client.LawyerId == owner && x.Amount > x.Paid)
            .Select(x => new OfficeDue(x.Id, x.ClientId, x.Client.ClientName, x.Title, x.Due, x.Amount - x.Paid)).ToListAsync(ct);
        rows.AddRange(await db.OriginalDocuments.Where(x => x.Client.LawyerId == owner && x.IsActive && x.Due.HasValue && x.Returned == null)
            .Select(x => new OfficeDue(x.Id, x.ClientId, x.Client.ClientName, x.Title, x.Due!.Value, null)).ToListAsync(ct));
        return rows;
    }

    public async Task<OfficeSummary> Summary(Guid owner, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var start = OfficeDates.UtcStart(from);
        var until = OfficeDates.UtcStart(to.AddDays(1));
        var totals = await Totals(db, owner, from, to, ct);
        var today = OfficeDates.Today;
        var fees = db.FeeInstallments.Where(f => f.Client.LawyerId == owner && f.IsActive);
        var originals = db.OriginalDocuments.Where(o => o.Client.LawyerId == owner && o.IsActive);
        return new OfficeSummary(from, to, totals.Income, totals.Expense, totals.Collected,
            await fees.SumAsync(f => f.Amount - f.Paid, ct),
            await fees.Where(f => f.Due < today).SumAsync(f => f.Amount - f.Paid, ct),
            await db.LawyerTasks.CountAsync(t => t.LawyerId == owner && t.IsActive && t.CompletedAt >= start && t.CompletedAt < until, ct),
            await db.AgendaItems.CountAsync(a => a.Case.LawyerId == owner && a.IsActive && a.Status == AgendaStatus.Completed &&
                a.Date >= start && a.Date < until, ct),
            await db.ClientContacts.CountAsync(c => c.Client.LawyerId == owner && c.IsActive && c.Day >= from && c.Day <= to, ct),
            await originals.CountAsync(x => x.Received >= from && x.Received <= to, ct),
            await originals.CountAsync(x => x.Returned >= from && x.Returned <= to, ct));
    }

    internal static async Task<List<StaleFile>> Stale(IApplicationDbContext db, Guid owner, DateOnly today, int days, CancellationToken ct)
    {
        var cutoff = OfficeDates.UtcStart(today.AddDays(1 - days));
        var open = db.Cases.Where(c => c.LawyerId == owner && c.IsActive && c.Status == CaseStatus.Open &&
            c.Created < cutoff && (c.Updated == null || c.Updated < cutoff));
        var files = await open.Select(c => new
        {
            c.Id, c.Title, c.Number, c.Created, c.Updated,
            Task = db.LawyerTasks.Where(t => t.CaseId == c.Id && t.LawyerId == owner && t.IsActive)
                .Max(t => t.Updated ?? (DateTime?)t.Created),
            Custody = db.OriginalDocuments.Where(x => x.CaseId == c.Id && x.IsActive && x.Client.LawyerId == owner)
                .Max(x => x.Updated ?? (DateTime?)x.Created),
            Fees = db.FeeInstallments.Where(x => x.CaseId == c.Id && x.IsActive && x.Client.LawyerId == owner)
                .Max(x => x.Updated ?? (DateTime?)x.Created),
            Document = db.CaseSourceDocuments.Where(d => d.CaseId == c.Id).Max(d => (DateTime?)d.CreatedAtUtc),
            Contact = db.ClientContacts.Where(t => t.CaseId == c.Id && t.Client.LawyerId == owner && t.IsActive)
                .Max(t => (DateOnly?)t.Day),
            Agenda = db.AgendaItems.Where(a => a.CaseId == c.Id && a.IsActive).Max(a => a.Updated ?? (DateTime?)a.Created),
            Hearing = db.AgendaItems.Where(a => a.CaseId == c.Id && a.IsActive && a.Status == AgendaStatus.Completed)
                .Max(a => (DateTimeOffset?)a.Date)
        }).ToListAsync(ct);
        return files.Select(c =>
        {
            var last = new[] { c.Created, c.Updated, c.Task, c.Document, c.Custody, c.Fees, c.Agenda, c.Hearing?.UtcDateTime }.Max()!.Value;
            var day = OfficeDates.Day(new DateTimeOffset(DateTime.SpecifyKind(last, DateTimeKind.Utc)));
            return new StaleFile(c.Id, c.Title, c.Number, c.Contact > day ? c.Contact.Value : day);
        }).Where(x => x.Last <= today.AddDays(-days)).OrderBy(x => x.Last).ToList();
    }

    public async Task<CaseRegisterSummary?> CaseSummary(Guid owner, Guid caseId, CancellationToken ct)
    {
        var client = await db.Cases.Where(c => c.LawyerId == owner && c.Id == caseId && c.IsActive &&
            c.Client != null && c.Client.LawyerId == owner && c.Client.IsActive).Select(c => c.ClientId).SingleOrDefaultAsync(ct);
        if (client == null) return null;
        var fees = await db.FeeInstallments.Where(x => x.IsActive && x.ClientId == client && x.CaseId == caseId)
            .GroupBy(x => x.ClientId).Select(g => new { Total = g.Sum(x => x.Amount), Paid = g.Sum(x => x.Paid) }).SingleOrDefaultAsync(ct);
        var originals = await db.OriginalDocuments.CountAsync(x => x.ClientId == client && x.CaseId == caseId &&
            x.IsActive && x.Returned == null, ct);
        var contact = await db.ClientContacts.Where(x => x.ClientId == client && x.CaseId == caseId && x.IsActive)
            .OrderByDescending(x => x.Day).ThenByDescending(x => x.Created)
            .Select(x => new { x.Summary, x.Day }).FirstOrDefaultAsync(ct);
        return new CaseRegisterSummary(fees?.Total ?? 0, fees?.Paid ?? 0, originals, contact?.Summary, contact?.Day);
    }

    public async Task<OfficeAlerts> Alerts(Guid owner, DateTimeOffset now, int? dueCount, CancellationToken ct)
    {
        var tomorrow = OfficeDates.Day(now).AddDays(1);
        var start = OfficeDates.UtcStart(tomorrow);
        var end = OfficeDates.UtcStart(tomorrow.AddDays(1));
        var upcoming = db.AgendaItems.Where(a => a.IsActive && a.Case.IsActive && a.Case.LawyerId == owner &&
            a.Status == AgendaStatus.Scheduled && a.Date >= now);
        var soon = now.AddMinutes(60);
        var counts = await upcoming.GroupBy(a => a.Case.LawyerId).Select(g => new
        {
            Tomorrow = g.Count(a => a.Date >= start && a.Date < end),
            Soon = g.Count(a => a.Date < soon),
            Next = g.Min(a => a.Date)
        }).SingleOrDefaultAsync(ct);
        return new OfficeAlerts(dueCount, counts?.Tomorrow ?? 0, counts?.Soon ?? 0, counts?.Next);
    }
}
