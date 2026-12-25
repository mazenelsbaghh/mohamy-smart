using System.Net;
using Lawyer.Application.Common.Interface;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Lawyer.Core.Models.Agenda;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Application.Services;

public record SessionResult(string Outcome, string? Decision, DateOnly? Next, TimeOnly? Time, string? Work);
public record CountInput(decimal Actual, decimal Expected, string? Notes);
public record OfficeEvent(DateOnly Day, string Kind, string Description);
public record DirectoryRow(string Name, string Phone, string? Title, string? Number, string? Court, string? Type, string? Opponent);
public record Transfer(List<DirectoryRow> Rows, bool Preview);

public sealed class OfficePractice(IApplicationDbContext db)
{
    private static Result<bool> Invalid(string message) => Result<bool>.Error(HttpStatusCode.BadRequest, message);
    private async Task<Result<bool>> Save(CancellationToken ct)
    {
        try { await db.SaveChangesAsync(ct); return Result<bool>.Success(data: true); }
        catch (DbUpdateException) { return Invalid("تعذّر حفظ التغييرات. حدّث الصفحة وراجع آخر حركة."); }
    }

    public async Task<Result<bool>> Finish(Guid owner, Guid id, SessionResult input, CancellationToken ct)
    {
        var session = await db.AgendaItems.OfType<SessionAgendaItem>().Include(s => s.Case).SingleOrDefaultAsync(s =>
            s.Id == id && s.IsActive && s.Case.LawyerId == owner && s.Case.IsActive, ct);
        if (session == null || session.Status != AgendaStatus.Scheduled) return Invalid("الجلسة غير متاحة أو سُجّلت نتيجتها.");
        var today = OfficeDates.Today;
        if (input.Outcome is not ("تأجيل" or "حجز للحكم" or "صدور حكم" or "شطب" or "إحالة" or "قرار آخر") ||
            input.Decision?.Length > 900 || input.Work?.Length > 800 || OfficeDates.Day(session.Date) > today ||
            input.Next.HasValue != input.Time.HasValue || (input.Outcome == "قرار آخر" && string.IsNullOrWhiteSpace(input.Decision)))
            return Invalid("راجع النتيجة والتاريخ والوقت. لا يمكن إنهاء جلسة يوم قادم.");
        var postponed = input.Outcome == "تأجيل";
        if (input.Next is DateOnly day && input.Time is TimeOnly time)
        {
            var local = day.ToDateTime(time);
            if (OfficeDates.Cairo.IsInvalidTime(local) || OfficeDates.Cairo.IsAmbiguousTime(local))
                return Invalid("الوقت غير متاح بتوقيت القاهرة.");
            var date = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(local, OfficeDates.Cairo));
            if (date <= session.Date || await db.AgendaItems.OfType<SessionAgendaItem>().AnyAsync(a =>
                a.IsActive && a.CaseId == session.CaseId && (a.PreviousSessionId == id || a.Date == date), ct))
                return Invalid("راجع الموعد. لازم يكون بعد الجلسة وبلا تكرار.");
            db.AgendaItems.Add(new SessionAgendaItem { CaseId = session.CaseId, Date = date,
                PreviousSessionId = id, CourtName = session.CourtName, SessionType = session.SessionType,
                Title = session.Title, Status = AgendaStatus.Scheduled, PreviousDecision = input.Outcome });
        }
        session.Status = postponed ? AgendaStatus.Postponed : AgendaStatus.Completed;
        session.Outcome = string.IsNullOrWhiteSpace(input.Decision) ? input.Outcome : $"{input.Outcome} · {input.Decision.Trim()}";
        session.Case.Updated = DateTime.UtcNow;
        var task = await db.LawyerTasks.SingleOrDefaultAsync(t => t.LawyerId == owner && t.SourceAgendaId == id, ct);
        if (task == null)
        {
            task = new LawyerTask { CaseId = session.CaseId, LawyerId = owner, SourceAgendaId = id };
            db.LawyerTasks.Add(task);
        }
        task.IsActive = true;
        task.CompletedAt = null;
        task.Title = postponed && input.Next == null ? "تأكيد موعد التأجيل" : "متابعة قرار الجلسة";
        task.Notes = string.IsNullOrWhiteSpace(input.Work) ? session.Outcome : input.Work.Trim();
        task.Date = (input.Next > today ? input.Next.Value.AddDays(-1) : today).ToDateTime(TimeOnly.MinValue);
        return await Save(ct);
    }

    public async Task<Result<bool>> Reconcile(Guid owner, CountInput input, CancellationToken ct)
    {
        var today = OfficeDates.Today;
        if (input.Actual is < 0 or > 9999999999.99m || decimal.Round(input.Actual, 2) != input.Actual ||
            input.Notes?.Length > 240 || (input.Actual != input.Expected && string.IsNullOrWhiteSpace(input.Notes)))
            return Invalid("راجع المبلغ وسجّل سبب فرق الجرد.");
        var lines = await OfficeReports.Ledger(db, owner, null, ct);
        var expected = lines.Where(r => r.Day <= today && r.Channel == "Cash" && r.VoidReason == null)
            .Sum(x => x.Income ? x.Amount : -x.Amount);
        if (expected != input.Expected || await db.CashCounts.AnyAsync(x => x.LawyerId == owner && x.Day == today, ct))
            return Invalid("تغيّر الرصيد أو سُجّل جرد اليوم بالفعل. حدّث الخزينة.");
        db.CashCounts.Add(new CashCount { LawyerId = owner, Day = today, Expected = expected, Actual = input.Actual, Notes = input.Notes ?? "" });
        return await Save(ct);
    }

    public async Task<object> Counts(Guid owner, CancellationToken ct) => await db.CashCounts.Where(c => c.LawyerId == owner)
        .OrderByDescending(c => c.Day).Take(31).Select(c => new { c.Day, c.Expected, c.Actual, c.Notes }).ToListAsync(ct);

    public async Task<List<OfficeEvent>> Timeline(Guid owner, Guid id, CancellationToken ct)
    {
        var file = await db.Cases.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id && c.LawyerId == owner && c.IsActive, ct);
        if (file == null) return [];
        static DateOnly Day(DateTime value) => OfficeDates.Day(new DateTimeOffset(DateTime.SpecifyKind(value, DateTimeKind.Utc)));
        List<OfficeEvent> items = [new(Day(file.Created), "فتح القضية", file.Title)];
        var agenda = await db.AgendaItems.Where(a => a.CaseId == id && a.IsActive).ToListAsync(ct);
        items.AddRange(agenda.Select(a => new OfficeEvent(OfficeDates.Day(a.Date), "الأجندة",
            a is SessionAgendaItem { Outcome: not null } s ? s.Title + " · " + s.Outcome : a.Title)));
        items.AddRange(await db.ClientContacts.Where(c => c.CaseId == id && c.IsActive && c.Client.LawyerId == owner)
            .Select(c => new OfficeEvent(c.Day, c.Channel, c.Summary)).ToListAsync(ct));
        var docs = await db.OriginalDocuments.Where(d => d.CaseId == id && d.IsActive && d.Client.LawyerId == owner).ToListAsync(ct);
        foreach (var doc in docs)
        {
            items.Add(new(doc.Received, "استلام أصل", doc.Title));
            if (doc.Returned is DateOnly day) items.Add(new(day, "رد أصل", doc.Title + " · " + doc.Recipient));
        }
        var drafts = await db.AiJobs.Where(j => j.CaseId == id && j.Status == AiJobStatus.Completed &&
            (j.StepType == AiStepType.DefenseMemoDraft || j.StepType == AiStepType.StatementOfClaimsDraft ||
            j.StepType == AiStepType.AppealBriefAssembly || j.StepType == AiStepType.AdminComplaintAssembly ||
            j.StepType == AiStepType.LegalWarningAssembly || j.StepType == AiStepType.RulingAnalysisFeasibilityReport ||
            j.StepType == AiStepType.ExecRequestAssembly)).Select(j => new { j.StepType, At = j.CompletedAt ?? j.CreatedAt }).ToListAsync(ct);
        items.AddRange(drafts.Select(j => new OfficeEvent(Day(j.At), "إعداد مسودة", j.StepType switch
        {
            AiStepType.DefenseMemoDraft => "مذكرة الدفاع", AiStepType.StatementOfClaimsDraft => "صحيفة الدعوى",
            AiStepType.AppealBriefAssembly => "صحيفة الاستئناف", AiStepType.AdminComplaintAssembly => "شكوى إدارية",
            AiStepType.LegalWarningAssembly => "إنذار رسمي", AiStepType.RulingAnalysisFeasibilityReport => "تحليل حكم",
            _ => "طلب تنفيذي"
        })));
        items.AddRange(await db.FeeInstallments.Where(f => f.CaseId == id && f.IsActive && f.Client.LawyerId == owner)
            .Select(f => new OfficeEvent(f.Due, "استحقاق قسط", f.Title)).ToListAsync(ct));
        var uploads = await db.CaseSourceDocuments.Where(d => d.CaseId == id).Select(d => new {d.Title, d.CreatedAtUtc}).ToListAsync(ct);
        items.AddRange(uploads.Select(d => new OfficeEvent(Day(d.CreatedAtUtc), "مستند", d.Title)));
        var lines = await db.ClientTransactions.Where(t => t.Client.LawyerId == owner && t.IsActive && t.CaseId == id)
            .Select(t => new { t.TransactionDate, t.Description, t.Type, t.Amount, t.VoidReason }).ToListAsync(ct);
        items.AddRange(lines.Select(t => new OfficeEvent(DateOnly.FromDateTime(t.TransactionDate),
            t.VoidReason != null ? "ملغاة" : t.Type == TransactionType.Income ? "قبض" : "صرف", $"{t.Amount} ج.م · {t.Description}")));
        items.AddRange(await db.LawyerTasks.Where(t => t.LawyerId == owner && t.CaseId == id && t.IsActive)
            .Select(t => new OfficeEvent(DateOnly.FromDateTime(t.Date), t.CompletedAt == null ? "متابعة" : "مهمة منجزة", t.Title)).ToListAsync(ct));
        return items.OrderByDescending(e => e.Day).ToList();
    }

    public async Task<object> ClientSummary(Guid owner, Guid id, CancellationToken ct)
    {
        var fees = await db.FeeInstallments.Where(x => x.ClientId == id && x.Client.LawyerId == owner && x.IsActive)
            .GroupBy(f => f.ClientId).Select(g => new { Total = g.Sum(f => f.Amount), Paid = g.Sum(f => f.Paid) }).FirstOrDefaultAsync(ct);
        var last = await db.ClientContacts.Where(c => c.ClientId == id && c.Client.LawyerId == owner && c.IsActive)
            .OrderByDescending(c => c.Day).ThenByDescending(c => c.Created).Select(c => new { c.Day, c.Summary }).FirstOrDefaultAsync(ct);
        var originals = await db.OriginalDocuments.CountAsync(d => d.ClientId == id && d.Client.LawyerId == owner &&
            d.IsActive && d.Returned == null, ct);
        var next = await db.AgendaItems.Where(a => a.Case.ClientId == id && a.Case.LawyerId == owner && a.IsActive &&
            a.Case.IsActive && a.Status == AgendaStatus.Scheduled && a.Date >= DateTimeOffset.UtcNow)
            .OrderBy(a => a.Date).Select(a => new { a.Title, a.Date }).FirstOrDefaultAsync(ct);
        return new { total = fees?.Total ?? 0, paid = fees?.Paid ?? 0, originals, last, next };
    }

    public async Task<object> Search(Guid owner, string? q, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(q) || q.Length > 140) return Array.Empty<object>();
        var term = q.Trim();
        var docs = await db.OriginalDocuments.Where(x => x.IsActive && x.Client.LawyerId == owner &&
            (x.Location.Contains(term) || x.Title.Contains(term) || x.Id.ToString() == term))
            .Take(5).Select(x => new {x.Id,x.Title,x.Location}).ToListAsync(ct);
        var hits = docs.Select(d => new { name = d.Title, detail = d.Location, path = "/office?view=originals&record="+d.Id }).ToList();
        var powers = await db.PowerOfAttorneys.Where(x => x.IsActive && x.LawyerId == owner && x.Number.Contains(term))
            .Take(5).Select(x => new {x.Id,x.Title,x.Number}).ToListAsync(ct);
        hits.AddRange(powers.Select(p => new { name = p.Title, detail = "توكيل "+p.Number, path = "/legal-library/power-of-attorneys?power="+p.Id }));
        var cases = await db.Cases.Where(c => c.LawyerId == owner && c.IsActive && c.ApponentName.Contains(term))
            .Take(4).Select(c => new { c.Id,c.Title,c.ApponentName }).ToListAsync(ct);
        hits.AddRange(cases.Select(c => new { name = c.Title, detail = "الخصم · "+c.ApponentName, path = "/cases/"+c.Id }));
        Guid.TryParse(term, out var id);
        var lines = await db.ClientTransactions.Where(t => t.Client.LawyerId == owner && t.IsActive && (t.Id == id || t.Description.Contains(term)))
            .Take(4).Select(t => new {t.Id,t.Description}).ToListAsync(ct);
        lines.AddRange(await db.OfficeCashEntries.Where(t => t.LawyerId == owner && t.IsActive && (t.Id == id || t.Description.Contains(term)))
            .Take(4).Select(t => new {t.Id,t.Description}).ToListAsync(ct));
        hits.AddRange(lines.Select(l => new { name = l.Description, detail = "حركة خزينة", path = "/office?view=money&record="+l.Id }));
        return hits;
    }

    public async Task<object> Directory(Guid owner, CancellationToken ct)
    {
        var clients = await db.Clients.Where(c => c.LawyerId == owner && c.IsActive)
            .Select(c => new { c.Id, c.ClientName, c.PhoneNumber }).ToListAsync(ct);
        var files = await db.Cases.Where(c => c.LawyerId == owner && c.IsActive)
            .Select(c => new { c.Id, c.ClientId, c.Title, c.Number, c.Court, Type = c.CaseType.Title, c.ApponentName }).ToListAsync(ct);
        var types = await db.CaseTypes.Select(t => t.Title).ToListAsync(ct);
        return new {clients, files, types};
    }

    public async Task<Result<string>> Import(Guid owner, Transfer input, CancellationToken ct)
    {
        static Result<string> Error(string message) => Result<string>.Error(HttpStatusCode.BadRequest, message);
        if (input.Rows is not { Count: > 0 and <= 2000 }) return Error("اختر من صف واحد إلى ٢٠٠٠ صف.");
        var people = await db.Clients.Where(c => c.LawyerId == owner && c.IsActive).ToListAsync(ct);
        var types = await db.CaseTypes.ToListAsync(ct);
        var files = await db.Cases.Where(c => c.LawyerId == owner && c.IsActive).Select(c => new { c.Number, c.Court, c.ClientId }).ToListAsync(ct);
        var keys = files.Select(c => (c.Number.Trim(), c.Court.Trim(), c.ClientId)).ToHashSet();
        int added = 0, inserted = 0, skipped = 0, index = 1;
        foreach (var r in input.Rows)
        {
            index++;
            if (r == null || string.IsNullOrWhiteSpace(r.Name) || r.Name.Length > 160 || string.IsNullOrWhiteSpace(r.Phone) ||
                !System.Text.RegularExpressions.Regex.IsMatch(r.Phone, @"^0[0-9]{9,10}$") ||
                r.Title?.Length > 180 || r.Number?.Length > 60 || r.Court?.Length > 150 || r.Opponent?.Length > 160)
                return Error($"راجع بيانات الصف {index} ورقم الهاتف شامل الصفر.");
            var matches = people.Where(p => p.PhoneNumber.Trim() == r.Phone).ToList();
            if (matches.Count > 1 || (matches.Count == 1 && matches[0].ClientName.Trim() != r.Name.Trim()))
                return Error($"رقم الهاتف مرتبط باسم آخر أو أكثر من موكل في الصف {index}.");
            var person = matches.SingleOrDefault();
            if (person == null)
            {
                person = new Client { Id = Guid.NewGuid(), LawyerId = owner, ClientName = r.Name.Trim(), PhoneNumber = r.Phone };
                people.Add(person);
                db.Clients.Add(person);
                added++;
            }
            if (string.IsNullOrWhiteSpace(r.Title) && string.IsNullOrWhiteSpace(r.Number) && string.IsNullOrWhiteSpace(r.Court) &&
                string.IsNullOrWhiteSpace(r.Type) && string.IsNullOrWhiteSpace(r.Opponent)) { if (matches.Count > 0) skipped++; continue; }
            var type = types.FirstOrDefault(t => t.Title == r.Type?.Trim());
            if (type == null || string.IsNullOrWhiteSpace(r.Number) || string.IsNullOrWhiteSpace(r.Court) || string.IsNullOrWhiteSpace(r.Title))
                return Error($"راجع عنوان القضية ورقمها والمحكمة والنوع في الصف {index}.");
            if (!keys.Add((r.Number.Trim(), r.Court.Trim(), person.Id))) { skipped++; continue; }
            db.Cases.Add(new Case { LawyerId = owner, ClientId = person.Id, ClientName = person.ClientName, CaseTypeId = type.Id,
                Title = r.Title.Trim(), Court = r.Court.Trim(), Number = r.Number.Trim(), ApponentName = r.Opponent?.Trim() ?? "" });
            inserted++;
        }
        if (!input.Preview && !(await Save(ct)).Succeeded) return Error("تعذّر استيراد السجلات.");
        return Result<string>.Success(data: $"موكلون جدد {added} · قضايا جديدة {inserted} · صفوف مكررة {skipped}");
    }
}
