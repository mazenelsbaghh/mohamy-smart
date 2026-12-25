using System.Net;
using Lawyer.Application.Common.Interface;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Lawyer.Core.Models.Agenda;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Application.Services;

public record OfficeTaskInput(string Title, DateOnly Date, Guid? CaseId, string? Notes, bool IsDeadline = false);
public record OfficeTaskChange(string Version, bool Completed, DateOnly? Date);
public record ReminderChange(DateOnly? Previous, DateOnly? Date);
public record OfficeReminder(string Kind, Guid Id, string Title, DateOnly Date);
public record OfficeTaskRow(Guid Id, string Title, DateTime Date, TimeSpan? Time, string? Notes,
    Guid? CaseId, string? CaseTitle, DateTimeOffset? CompletedAt, byte[] Version, Guid? ClientId, bool IsDeadline);
public record OfficePriorities(int Late, int Today, List<OfficeTaskRow> Items);
public record OfficeAppointment(Guid Id, string Title, DateTimeOffset Date, Guid CaseId, string CaseTitle, DateTimeOffset? EndDate, bool Session);
public record FailedService(Guid Id, string Target, string? Number);
public record CaseGap(Guid Id, string Title, string Number, bool Client, bool Court, bool Facts, bool Power);
public record OfficeBoard(DateOnly Today, List<OfficeTaskRow> Tasks, List<OfficeAppointment> Agenda,
    List<OfficeReminder> Reminders, List<CaseGap> Gaps, List<FailedService> FailedPapers, decimal Income, decimal Expense, List<OfficeDue> Dues, List<StaleFile> Stale, int CompletedCount = 0, int GapCount = 0);

public class OfficeOperationsService(IApplicationDbContext db)
{
    private static readonly TimeZoneInfo Cairo = TimeZoneInfo.FindSystemTimeZoneById("Africa/Cairo");
    private static readonly Result<bool> Conflict = Result<bool>.Error(HttpStatusCode.Conflict,
        "اتغيّرت البيانات من جهاز تاني. حدّث الصفحة قبل ما تحاول تاني.");
    private static readonly Result<bool> Missing = Result<bool>.Error(HttpStatusCode.NotFound, "العنصر غير متاح للمتابعة.");

    private IQueryable<ProcessServerPaper> Papers(Guid owner) => db.ProcessServerPapers.Where(p =>
        p.LawyerId == owner && p.IsActive &&
        (p.Status == ProcessServerPaperStatus.Pending || p.Status == ProcessServerPaperStatus.InProgress));

    private IQueryable<ProcessServerPaper> FailedPapers(Guid owner) => db.ProcessServerPapers.Where(p =>
        p.LawyerId == owner && p.IsActive && p.Status == ProcessServerPaperStatus.Failed);

    private IQueryable<PowerOfAttorney> Powers(Guid owner) => db.PowerOfAttorneys.Where(p =>
        p.IsActive && !p.IsCanceled && (p.LawyerId == owner || (p.LawyerId == null &&
        p.Client != null && p.Client.LawyerId == owner && p.Client.IsActive)));

    public async Task<List<OfficeReminder>> Reminders(Guid owner, CancellationToken ct)
    {
        var rows = await Papers(owner).Where(p => p.FollowUpDate.HasValue)
            .Select(p => new OfficeReminder("paperFollowUp", p.Id, p.TargetName, p.FollowUpDate!.Value)).ToListAsync(ct);
        rows.AddRange(await Powers(owner).Where(p => p.ReminderEndDate.HasValue)
            .Select(p => new OfficeReminder("poaEnd", p.Id, p.Title + " · " + p.Number, p.ReminderEndDate!.Value)).ToListAsync(ct));
        return rows;
    }

    public async Task<Result<bool>> SetReminder(Guid owner, string kind, Guid id, ReminderChange input, CancellationToken ct)
    {
        if (kind == "paperFollowUp")
        {
            var paper = await Papers(owner).SingleOrDefaultAsync(p => p.Id == id, ct);
            if (paper == null) return Missing;
            if (input.Previous != paper.FollowUpDate) return Conflict;
            paper.FollowUpDate = input.Date;
        }
        else if (kind == "poaEnd")
        {
            var power = await Powers(owner).SingleOrDefaultAsync(p => p.Id == id, ct);
            if (power == null) return Missing;
            if (input.Previous != power.ReminderEndDate) return Conflict;
            power.ReminderEndDate = input.Date;
        }
        else return Missing;
        return await Save(ct);
    }

    public async Task<Result<bool>> AddTask(Guid owner, OfficeTaskInput input, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(input.Title) || input.Title.Length > 180 || input.Notes?.Length > 1000 || input.Date == default)
            return Result<bool>.Error(HttpStatusCode.BadRequest, "اكتب اسم المهمة وحدّد يوم المتابعة.");
        if (input.CaseId.HasValue && !await db.Cases.AnyAsync(c =>
            c.Id == input.CaseId && c.IsActive && c.LawyerId == owner, ct)) return Missing;
        db.LawyerTasks.Add(new LawyerTask
        {
            LawyerId = owner, IsDeadline = input.IsDeadline, Title = input.Title.Trim(), Notes = input.Notes?.Trim(),
            Date = input.Date.ToDateTime(TimeOnly.MinValue), CaseId = input.CaseId
        });
        return await Save(ct);
    }

    public async Task<Result<bool>> UpdateTask(Guid owner, Guid id, OfficeTaskChange change, CancellationToken ct)
    {
        var task = await db.LawyerTasks.SingleOrDefaultAsync(t => t.Id == id && t.LawyerId == owner && t.IsActive, ct);
        if (task == null) return Missing;
        if (Convert.ToBase64String(task.RowVersion) != change.Version) return Conflict;
        if (change.Date is { } date)
        {
            if (task.CompletedAt.HasValue || change.Completed || date == DateOnly.MinValue) return Conflict;
            task.Date = date.ToDateTime(TimeOnly.MinValue);
        }
        if (task.CompletedAt.HasValue != change.Completed)
            task.CompletedAt = change.Completed ? DateTimeOffset.UtcNow : null;
        return await Save(ct);
    }

    private async Task<Result<bool>> Save(CancellationToken ct)
    {
        try { await db.SaveChangesAsync(ct); return Result<bool>.Success(data: true); }
        catch (DbUpdateConcurrencyException) { return Conflict; }
    }

    public async Task<int> DueCount(Guid owner, DateTimeOffset now, CancellationToken ct)
    {
        var day = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, Cairo).Date);
        var tomorrow = day.AddDays(1).ToDateTime(TimeOnly.MinValue);
        return await db.LawyerTasks.CountAsync(t => t.LawyerId == owner && t.IsActive && t.CompletedAt == null && t.Date < tomorrow, ct)
            + await db.FeeInstallments.CountAsync(i => i.Client.LawyerId == owner && i.IsActive && i.Paid < i.Amount && i.Due <= day, ct)
            + await db.OriginalDocuments.CountAsync(i => i.Client.LawyerId == owner && i.IsActive && i.Returned == null && i.Due <= day, ct)
            + await FailedPapers(owner).CountAsync(ct)
            + await Papers(owner).CountAsync(p => p.FollowUpDate <= day, ct)
            + await Powers(owner).CountAsync(p => p.ReminderEndDate <= day, ct);
    }

    public async Task<OfficePriorities> Priorities(Guid owner, DateTimeOffset now, CancellationToken ct)
    {
        var start = OfficeDates.Day(now).ToDateTime(TimeOnly.MinValue);
        var end = start.AddDays(1);
        var counts = await db.LawyerTasks.Where(t => t.LawyerId == owner && t.IsActive && t.CompletedAt == null && t.Date < end)
            .GroupBy(t => t.LawyerId)
            .Select(g => new { Late = g.Count(t => t.Date < start), Today = g.Count(t => t.Date >= start) })
            .SingleOrDefaultAsync(ct);
        var items = counts == null ? new List<OfficeTaskRow>() : await Tasks(owner, dueBy: end).Take(3).ToListAsync(ct);
        return new OfficePriorities(counts?.Late ?? 0, counts?.Today ?? 0, items);
    }

    private IQueryable<OfficeTaskRow> Tasks(Guid owner, Guid? caseId = null, DateTime? dueBy = null)
    {
        var cases = db.Cases.AsNoTracking().Where(c => c.LawyerId == owner && c.IsActive);
        var tasks = db.LawyerTasks.AsNoTracking().Where(t => t.LawyerId == owner && t.IsActive);
        if (caseId.HasValue) tasks = tasks.Where(t => t.CaseId == caseId && t.CompletedAt == null);
        if (dueBy.HasValue) tasks = tasks.Where(t => t.CompletedAt == null && t.Date < dueBy.Value);
        return from t in tasks
            join c in cases on t.CaseId equals c.Id into matches
            from c in matches.DefaultIfEmpty()
            orderby (dueBy.HasValue && t.IsDeadline) descending, t.Date, t.Time, t.Id
            select new OfficeTaskRow(t.Id, t.Title, t.Date, t.Time, t.Notes,
                c == null ? null : c.Id, c == null ? null : c.Title, t.CompletedAt, t.RowVersion, t.ClientId, t.IsDeadline);
    }

    public async Task<List<OfficeTaskRow>> CaseTasks(Guid owner, Guid caseId, CancellationToken ct)
    {
        var rows = await Tasks(owner, caseId).ToListAsync(ct);
        return rows.Where(t => t.CaseId == caseId).ToList();
    }

    private IQueryable<CaseGap> Gaps(Guid owner)
    {
        return db.Cases.AsNoTracking().Where(c => c.LawyerId == owner && c.IsActive).Where(c => c.Status == CaseStatus.Open)
            .Select(c => new { c.Id, c.Title, c.Number, Client = !c.ClientId.HasValue,
                Court = string.IsNullOrWhiteSpace(c.Court), Facts = string.IsNullOrWhiteSpace(c.Facts),
                Power = c.PowerOfAttorney != null && c.PowerOfAttorney.IsCanceled })
            .Where(c => c.Client || c.Court || c.Facts || c.Power).OrderByDescending(c => c.Power).ThenBy(c => c.Number).ThenBy(c => c.Id)
            .Select(c => new CaseGap(c.Id, c.Title, c.Number, c.Client, c.Court, c.Facts, c.Power));

    }

    public async Task<object> Archive(Guid owner, string section, int page, CancellationToken ct)
    {
        const int size = 40;
        if (section == "gaps") return await Gaps(owner).Skip((page - 1) * size).Take(size).ToListAsync(ct);
        return await Tasks(owner).Where(t => t.CompletedAt != null)
            .OrderByDescending(t => t.CompletedAt).ThenBy(t => t.Id)
            .Skip((page - 1) * size).Take(size).ToListAsync(ct);
    }

    public async Task<object> Export(Guid owner, Guid actor, CancellationToken ct)
    {
        var practice = new OfficePractice(db);
        var register = new OfficeRegisterService(db);
        var money = (await register.Get(owner, null, "money", ct)).Data!;
        var originals = (await register.Get(owner, null, "originals", ct)).Data!;
        var contacts = (await register.Get(owner, null, "contacts", ct)).Data!;
        return new {
            exportedAt = DateTimeOffset.UtcNow, version = 1,
            directory = await practice.Directory(owner, ct),
            money.Fees, money.Ledger, originals.Originals, contacts.Contacts,
            tasks = await Tasks(owner).ToListAsync(ct),
            agenda = await db.AgendaItems.AsNoTracking().Where(a => a.IsActive && a.Case.LawyerId == owner)
                .Select(a => new { a.Id, a.CaseId, a.Title, a.Date, a.EndDate, a.Status,
                    Outcome = a is SessionAgendaItem ? ((SessionAgendaItem)a).Outcome : null,
                    Court = a is SessionAgendaItem ? ((SessionAgendaItem)a).CourtName : null,
                    Details = a is ActionAgendaItem ? ((ActionAgendaItem)a).ExecutionDetails : null }).ToListAsync(ct),
            counts = await db.CashCounts.Where(c => c.LawyerId == owner && c.IsActive)
                .Select(c => new {c.Day,c.Expected,c.Actual,c.Notes}).ToListAsync(ct),
            reminders = await Reminders(owner, ct),
            activity = await Activity(owner, actor)
                .Select(a => new {a.OccurredAt,a.Operation,a.Resource,a.Label,a.RecordId}).ToListAsync(ct)
        };
    }

    public async Task<OfficeBoard> Board(Guid owner, DateTimeOffset now, CancellationToken ct, int idleDays = 30, bool compact = false)
    {
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, Cairo).Date);
        var weekEnd = OfficeDates.UtcStart(today.AddDays(7));
        var monthStart = new DateOnly(today.Year, today.Month, 1);
        var tasks = await Tasks(owner).Where(t => !compact || t.CompletedAt == null).ToListAsync(ct);

        var agenda = await db.AgendaItems.Where(a => a.Case.LawyerId == owner && a.Case.IsActive && a.IsActive &&
            a.Status == AgendaStatus.Scheduled && a.Date < weekEnd).OrderBy(a => a.Date)
            .Select(a => new OfficeAppointment(a.Id, a.Title, a.Date, a.CaseId, a.Case.Title, a.EndDate, a is SessionAgendaItem)).ToListAsync(ct);

        var failed = await FailedPapers(owner).OrderByDescending(p => p.Updated)
            .Select(p => new FailedService(p.Id, p.TargetName, p.DeliveryNumber)).ToListAsync(ct);

        var gaps = compact ? new List<CaseGap>() : await Gaps(owner).ToListAsync(ct);
        var completedCount = compact ? await db.LawyerTasks.CountAsync(t => t.LawyerId == owner && t.IsActive && t.CompletedAt != null, ct)
            : tasks.Count(t => t.CompletedAt != null);
        var gapCount = compact ? await Gaps(owner).CountAsync(ct) : gaps.Count;
        var totals = await OfficeReports.Totals(db, owner, monthStart, today, ct);
        return new OfficeBoard(today, tasks, agenda, await Reminders(owner, ct), gaps, failed,
            totals.Income, totals.Expense,
            await OfficeReports.Dues(db, owner, ct), await OfficeReports.Stale(db, owner, today, idleDays, ct), completedCount, gapCount);
    }

    // A single actor can have written records for more than one office. Keep archived
    // records in history but never resolve an event through a different office's data.
    private IQueryable<OfficeActivity> Activity(Guid owner, Guid actor) =>
        db.OfficeActivities.AsNoTracking().Where(a => a.ActorId == actor && (
            a.Resource == "مهمة" && db.LawyerTasks.Any(t => t.Id == a.RecordId && t.LawyerId == owner) ||
            a.Resource == "قضية" && db.Cases.Any(t => t.Id == a.RecordId && t.LawyerId == owner) ||
            a.Resource == "موكل" && db.Clients.Any(t => t.Id == a.RecordId && t.LawyerId == owner) ||
            a.Resource == "موعد" && db.AgendaItems.Any(t => t.Id == a.RecordId && t.Case.LawyerId == owner) ||
            a.Resource == "مستند" && db.CaseSourceDocuments.Any(t => t.Id == a.RecordId && t.Case.LawyerId == owner) ||
            a.Resource == "تواصل" && db.ClientContacts.Any(t => t.Id == a.RecordId && t.Client.LawyerId == owner) ||
            a.Resource == "أصل مستند" && db.OriginalDocuments.Any(t => t.Id == a.RecordId && t.Client.LawyerId == owner) ||
            a.Resource == "اتفاق أتعاب" && db.FeeInstallments.Any(t => t.Id == a.RecordId && t.Client.LawyerId == owner) ||
            a.Resource == "تسليم مستند" && db.DocumentHandoffs.Any(t => t.Id == a.RecordId && t.Client.LawyerId == owner) ||
            a.Resource == "حركة مالية" && db.ClientTransactions.Any(t => t.Id == a.RecordId && t.Client.LawyerId == owner) ||
            a.Resource == "حركة خزينة" && db.OfficeCashEntries.Any(t => t.Id == a.RecordId && t.LawyerId == owner) ||
            a.Resource == "جرد الخزينة" && db.CashCounts.Any(t => t.Id == a.RecordId && t.LawyerId == owner) ||
            a.Resource == "عقد" && db.LegalContracts.Any(t => t.Id == a.RecordId && t.LawyerId == owner) ||
            a.Resource == "ورقة محضرين" && db.ProcessServerPapers.Any(t => t.Id == a.RecordId && t.LawyerId == owner) ||
            a.Resource == "توكيل" && db.PowerOfAttorneys.Any(t => t.Id == a.RecordId &&
                (t.LawyerId == owner || t.LawyerId == null && t.Client != null && t.Client.LawyerId == owner))));

    public Task<List<OfficeActivity>> History(Guid owner, Guid actor, int page, CancellationToken ct) =>
        Activity(owner, actor)
            .OrderByDescending(a => a.OccurredAt).ThenByDescending(a => a.Id)
            .Skip((page - 1) * 30).Take(30).ToListAsync(ct);
}
