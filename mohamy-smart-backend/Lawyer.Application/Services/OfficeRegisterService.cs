using System.Net;
using Lawyer.Application.Common.Interface;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Application.Services;

public record FeePart(DateOnly Due, decimal Amount);
public record AgreementInput(Guid Id, string Title, Guid? CaseId, decimal Total, List<FeePart> Parts);
public record PaymentInput(Guid Id, DateOnly Day, decimal Amount, decimal ExpectedPaid, bool LinkExisting = false, string Channel = "Cash");
public record CashInput(Guid Id, DateOnly Day, string Type, decimal Amount, string Description, Guid? ClientId = null,
    string Channel = "Cash", string Category = "General", Guid? CaseId = null, int MonthlyReminders = 0);
public record VoidInput(string Reason, bool Refund = false);
public record RescheduleInput(DateOnly Due, decimal Amount, decimal ExpectedAmount, decimal ExpectedPaid, DateOnly ExpectedDue);
public record ContactInput(Guid Id, DateOnly Day, string Channel, string Summary, Guid? CaseId, DateOnly? FollowUp);
public record OriginalInput(Guid Id, DateOnly Received, string Title, string Location, string FromName, DateOnly? Due, Guid? CaseId = null);
public record ReturnInput(DateOnly Day, string Recipient);
public record InstallmentRow(Guid ClientId, string ClientName, Guid Id, Guid AgreementId, string Title, Guid? CaseId, DateOnly Due, decimal Amount, decimal Paid);
public record OriginalRow(Guid ClientId, string ClientName, Guid? CaseId, Guid Id, string Title, string FromName, string Location, DateOnly Received, DateOnly? Due, DateOnly? Returned, string? Recipient);
public record ContactRow(Guid ClientId, string ClientName, Guid Id, DateOnly Day, string Channel, string Summary, Guid? CaseId, Guid? TaskId, DateTime? FollowUp, DateTimeOffset? CompletedAt);
public record ClientRegister(List<InstallmentRow> Fees, List<OriginalRow> Originals, List<ContactRow> Contacts, List<LedgerRow> Ledger);

public sealed class OfficeRegisterService(IApplicationDbContext db)
{
    private static bool Text(string? value, int length) => !string.IsNullOrWhiteSpace(value) && value.Length <= length;
    private static bool Money(decimal n) => n is > 0 and <= 9999999999.99m && decimal.Round(n, 2) == n;
    private static bool Occurred(DateOnly day) => day != default && day <= OfficeDates.Today;
    private static Result<bool> Invalid(string message) => Result<bool>.Error(HttpStatusCode.BadRequest, message);
    private static Result<bool> Missing() => Result<bool>.Error(HttpStatusCode.NotFound, "السجل غير متاح.");
    private static Result<bool> Changed() => Result<bool>.Error(HttpStatusCode.Conflict, "البيانات اتغيّرت أو اتسجلت قبل كده. حدّث الصفحة وراجع السجل.");
    private Task<bool> HasClient(Guid owner, Guid client, CancellationToken ct) =>
        db.Clients.AnyAsync(c => c.Id == client && c.LawyerId == owner && c.IsActive, ct);
    private async Task<bool> ValidLink(Guid owner, Guid client, Guid? file, CancellationToken ct) =>
        await HasClient(owner, client, ct) && (file == null || await db.Cases.AnyAsync(c =>
            c.LawyerId == owner && c.Id == file && c.IsActive && c.ClientId == client, ct));

    private async Task<Result<bool>> Save(CancellationToken ct)
    {
        try
        {
            await db.SaveChangesAsync(ct);
            return Result<bool>.Success(data: true);
        }
        catch (DbUpdateConcurrencyException) { return Changed(); }
    }

    public async Task<Result<ClientRegister>> Get(Guid owner, Guid? client, string section, CancellationToken ct)
    {
        if (section is not ("money" or "originals" or "contacts"))
            return Result<ClientRegister>.Error(HttpStatusCode.BadRequest, "القسم غير متاح.");
        if (client.HasValue && !await HasClient(owner, client.Value, ct))
            return Result<ClientRegister>.Error(HttpStatusCode.NotFound, "الموكل غير متاح.");
        var fees = section != "money" ? [] : await db.FeeInstallments.Where(x => (!client.HasValue || x.ClientId == client) &&
            x.Client.LawyerId == owner && x.IsActive)
            .OrderByDescending(x => x.Created).ThenBy(x => x.Due)
            .Select(x => new InstallmentRow(x.ClientId, x.Client.ClientName, x.Id, x.AgreementId, x.Title, x.CaseId, x.Due, x.Amount, x.Paid)).ToListAsync(ct);
        var originals = section != "originals" ? [] : await db.OriginalDocuments.Where(x => (!client.HasValue || x.ClientId == client) &&
            x.Client.LawyerId == owner && x.IsActive)
            .OrderBy(x => x.Returned.HasValue).ThenByDescending(x => x.Received)
            .Select(x => new OriginalRow(x.ClientId, x.Client.ClientName, x.CaseId, x.Id, x.Title, x.FromName, x.Location, x.Received, x.Due, x.Returned, x.Recipient)).ToListAsync(ct);
        var contacts = section != "contacts" ? [] : await (from c in db.ClientContacts where (!client.HasValue || c.ClientId == client) && c.Client.LawyerId == owner && c.IsActive
            join t in db.LawyerTasks.Where(t => t.IsActive && t.LawyerId == owner && (!client.HasValue || t.ClientId == client))
              on c.TaskId equals t.Id into link
            from t in link.DefaultIfEmpty()
            orderby c.Day descending, c.Created descending
            select new ContactRow(c.ClientId, c.Client.ClientName, c.Id, c.Day, c.Channel, c.Summary, c.CaseId, c.TaskId,
                t == null ? null : t.Date, t == null ? null : t.CompletedAt)).ToListAsync(ct);
        var ledger = section == "money" ? await OfficeReports.Ledger(db, owner, client, ct) : [];
        return Result<ClientRegister>.Success(new ClientRegister(fees, originals, contacts, ledger));
    }

    public async Task<Result<bool>> Agreement(Guid owner, Guid client, AgreementInput input, CancellationToken ct)
    {
        if (input.Id == Guid.Empty || !Text(input.Title, 160) || !Money(input.Total) ||
            input.Parts is not { Count: >= 1 and <= 60 } ||
            input.Parts.Any(p => p == null || !Money(p.Amount) || p.Due == default) ||
            input.Parts.Sum(p => p.Amount) != input.Total)
            return Invalid("راجع تواريخ الأقساط ومجموعها. لازم يساوي قيمة الاتفاق بالضبط.");
        if (!await ValidLink(owner, client, input.CaseId, ct)) return Missing();
        if (await db.FeeInstallments.AnyAsync(i => i.Id == input.Id, ct)) return Changed();
        foreach (var (part, index) in input.Parts.OrderBy(p => p.Due).Select((p, i) => (p, i)))
            db.FeeInstallments.Add(new FeeInstallment
            {
                Id = index == 0 ? input.Id : Guid.NewGuid(), AgreementId = input.Id,
                Title = input.Title.Trim(), ClientId = client, CaseId = input.CaseId, Due = part.Due, Amount = part.Amount
            });
        return await Save(ct);
    }

    public async Task<Result<bool>> Collect(Guid owner, Guid client, Guid id, PaymentInput input, CancellationToken ct)
    {
        if (input.Id == Guid.Empty || !Occurred(input.Day) || !Money(input.Amount) || !Channel(input.Channel))
            return Invalid("راجع مبلغ التحصيل وتاريخه.");
        var fee = await db.FeeInstallments.SingleOrDefaultAsync(f => f.Id == id && f.ClientId == client &&
            f.Client.LawyerId == owner && f.Client.IsActive && f.IsActive, ct);
        if (fee == null) return Missing();
        // Request ID is also the receipt ID. A retry never posts a second income entry.
        var previous = await db.ClientTransactions.SingleOrDefaultAsync(t => t.Id == input.Id && t.ClientId == client &&
            t.Type == TransactionType.Income && t.IsActive, ct);
        if (previous is { VoidReason: not null } or { RefundId: not null } || (previous != null && previous.Category != "General")) return Changed();
        if (input.LinkExisting && previous == null) return Missing();
        if (previous != null && (!input.LinkExisting || previous.FeeInstallmentId != null))
            return previous.FeeInstallmentId == id && previous.ClientId == client && previous.Amount == input.Amount &&
                DateOnly.FromDateTime(previous.TransactionDate) == input.Day ? Result<bool>.Success(data: true) : Changed();
        if (previous != null && (previous.Amount != input.Amount || DateOnly.FromDateTime(previous.TransactionDate) != input.Day))
            return Changed();
        if (input.ExpectedPaid != fee.Paid) return Changed();
        if (input.Amount > fee.Amount - fee.Paid) return Invalid("المبلغ أكبر من الباقي على القسط.");
        fee.Paid += input.Amount;
        if (previous != null)
        {
            if (previous.CaseId.HasValue && previous.CaseId != fee.CaseId) return Invalid("الحركة مسجّلة لقضية مختلفة.");
            previous.FeeInstallmentId = id;
            previous.CaseId = fee.CaseId;
        }
        else db.ClientTransactions.Add(new ClientTransaction
        {
            Id = input.Id, ClientId = client, FeeInstallmentId = id, CaseId = fee.CaseId, Channel = input.Channel, Amount = input.Amount,
            Type = TransactionType.Income, TransactionDate = input.Day.ToDateTime(TimeOnly.MinValue),
            Description = $"تحصيل أتعاب · {fee.Title} · قسط {fee.Due:yyyy-MM-dd}"
        });
        // The installment rowversion protects the balance and transaction in the same SaveChanges.
        return await Save(ct);
    }

    public async Task<Result<bool>> Cash(Guid owner, CashInput input, CancellationToken ct)
    {
        if (input.Id == Guid.Empty || !Occurred(input.Day) || !Money(input.Amount) ||
            !Channel(input.Channel) || input.MonthlyReminders is < 0 or > 12 ||
            (input.MonthlyReminders > 0 && input.Type != "Expense") ||
            input.Category is not ("General" or "Trust" or "Advance") ||
            (!input.ClientId.HasValue && (input.Category != "General" || input.CaseId.HasValue)) ||
            !Text(input.Description, 240) || input.Type is not ("Income" or "Expense"))
            return Invalid("راجع تاريخ الحركة والمبلغ والبيان.");
        for (int month = 1; month <= input.MonthlyReminders; month++)
            db.LawyerTasks.Add(new LawyerTask { LawyerId = owner, CaseId = input.CaseId, ClientId = input.ClientId,
                Date = input.Day.AddMonths(month).ToDateTime(TimeOnly.MinValue), Title = "مراجعة مصروف متكرر",
                Notes = $"{input.Description} · {input.Amount} ج.م · سجّل الحركة بعد السداد" });
        if (input.ClientId is { } client)
        {
            if (!await ValidLink(owner, client, input.CaseId, ct)) return Missing();
            if (input.Category != "General" && !await CanPost(client, input.Category, input.Type, input.Amount, ct))
                return Invalid("المبلغ يتجاوز رصيد الأمانة أو المصروفات المستحقة على الموكل.");
            if (await db.ClientTransactions.AnyAsync(e => e.Id == input.Id, ct)) return Changed();
            db.ClientTransactions.Add(new ClientTransaction { Id = input.Id, ClientId = client, Amount = input.Amount, Category = input.Category, Channel = input.Channel, CaseId = input.CaseId,
                TransactionDate = input.Day.ToDateTime(TimeOnly.MinValue), Description = input.Description.Trim(),
                Type = input.Type == "Income" ? TransactionType.Income : TransactionType.Expense });
            return await Save(ct);
        }
        if (await db.OfficeCashEntries.AnyAsync(e => e.Id == input.Id, ct)) return Changed();
        db.OfficeCashEntries.Add(new OfficeCashEntry
        {
            Id = input.Id, LawyerId = owner, Day = input.Day, Amount = input.Amount, Channel = input.Channel,
            Description = input.Description.Trim(), Type = input.Type == "Income" ? TransactionType.Income : TransactionType.Expense
        });
        return await Save(ct);
    }

    private static bool Channel(string channel) => channel is "Cash" or "Bank" or "Wallet";

    private async Task<bool> CanPost(Guid client, string category, string type, decimal amount, CancellationToken ct)
    {
        // Serialize checks on this client's balance by touching its rowversion in the same save.
        var person = await db.Clients.SingleAsync(c => c.Id == client, ct);
        person.Updated = DateTime.UtcNow;
        var balance = await db.ClientTransactions.Where(t => t.ClientId == client && t.IsActive &&
            t.Category == category && t.VoidReason == null).SumAsync(t => t.Type == TransactionType.Income ? t.Amount : -t.Amount, ct);
        balance += type == "Income" ? amount : -amount;
        return category == "Trust" ? balance >= 0 : balance <= 0;
    }

    public async Task<Result<bool>> Void(Guid owner, Guid id, VoidInput input, CancellationToken ct)
    {
        if (!Text(input.Reason, 240)) return Invalid("اكتب سبب إلغاء الحركة.");
        var line = await db.ClientTransactions.SingleOrDefaultAsync(t => t.Client.LawyerId == owner && t.Id == id && t.IsActive, ct);
        if (line == null)
        {
            var cash = await db.OfficeCashEntries.SingleOrDefaultAsync(t => t.Id == id && t.LawyerId == owner && t.IsActive, ct);
            if (cash == null || input.Refund) return Missing();
            if (cash.VoidReason != null) return Changed();
            cash.VoidReason = input.Reason.Trim();
        }
        else
        {
            if (line.VoidReason != null || line.RefundId != null || line.Amount <= 0) return Changed();
            if (input.Refund && (line.Category != "General" || line.Type != TransactionType.Income))
                return Invalid("الرد متاح للمبالغ المحصّلة من الموكل فقط.");
            if (line.Category != "General" && !await CanPost(line.ClientId, line.Category, line.Type.ToString(), -line.Amount, ct))
                return Invalid("راجع الحركات المرتبطة بالرصيد أولًا.");
            if (line.FeeInstallmentId is Guid feeId)
            {
                var fee = await db.FeeInstallments.SingleOrDefaultAsync(f => f.Id == feeId && f.ClientId == line.ClientId && f.IsActive, ct);
                if (fee == null || fee.Paid < line.Amount) return Changed();
                fee.Paid -= line.Amount;
            }
            if (input.Refund)
            {
                line.RefundId = Guid.NewGuid();
                db.ClientTransactions.Add(new ClientTransaction {
                    Id = line.RefundId.Value, ClientId = line.ClientId, CaseId = line.CaseId, Amount = -line.Amount,
                    TransactionDate = OfficeDates.Today.ToDateTime(TimeOnly.MinValue), Type = TransactionType.Income,
                    Channel = line.Channel, Description = "رد دفعة · " + input.Reason.Trim(), FeeInstallmentId = line.FeeInstallmentId
                });
            }
            else line.VoidReason = input.Reason.Trim();
        }
        return await Save(ct);
    }

    public async Task<Result<bool>> Reschedule(Guid owner, Guid id, RescheduleInput input, CancellationToken ct)
    {
        var fee = await db.FeeInstallments.SingleOrDefaultAsync(f => f.Id == id && f.Client.LawyerId == owner && f.IsActive, ct);
        if (fee == null) return Missing();
        if (fee.Paid != input.ExpectedPaid || fee.Amount != input.ExpectedAmount || fee.Due != input.ExpectedDue) return Changed();
        if (input.Due == default || !Money(input.Amount) || input.Amount < fee.Paid)
            return Invalid("القيمة الجديدة لازم تغطي المدفوع.");
        fee.Amount = input.Amount;
        fee.Due = input.Due;
        return await Save(ct);
    }

    public async Task<Result<bool>> Receive(Guid owner, Guid client, OriginalInput input, CancellationToken ct)
    {
        if (input.Id == Guid.Empty || !Occurred(input.Received) || input.Due < input.Received ||
            !Text(input.Title, 160) || !Text(input.Location, 160) || !Text(input.FromName, 160))
            return Invalid("راجع تاريخ استلام الأصل ومكان حفظه واسم من سلّمه.");
        if (!await ValidLink(owner, client, input.CaseId, ct)) return Missing();
        if (await db.OriginalDocuments.AnyAsync(d => d.Id == input.Id, ct)) return Changed();
        db.OriginalDocuments.Add(new OriginalDocument
        {
            Id = input.Id, ClientId = client, CaseId = input.CaseId, Title = input.Title.Trim(), Location = input.Location.Trim(),
            FromName = input.FromName.Trim(), Received = input.Received, Due = input.Due
        });
        return await Save(ct);
    }

    public async Task<Result<bool>> Return(Guid owner, Guid client, Guid id, ReturnInput input, CancellationToken ct)
    {
        var doc = await db.OriginalDocuments.SingleOrDefaultAsync(d => d.ClientId == client && d.Client.LawyerId == owner
            && d.Id == id && d.IsActive && d.Client.IsActive, ct);
        if (doc == null) return Missing();
        if (doc.Returned.HasValue) return Changed();
        if (!Text(input.Recipient, 160) || !Occurred(input.Day) || input.Day < doc.Received)
            return Invalid("راجع اسم المستلم وتاريخ رد الأصل.");
        doc.Returned = input.Day;
        doc.Recipient = input.Recipient.Trim();
        db.DocumentHandoffs.Add(new DocumentHandoff { ClientId = client, DocumentName = doc.Title,
            DeliveryDate = input.Day.ToDateTime(TimeOnly.MinValue) });
        return await Save(ct);
    }

    public async Task<Result<bool>> Contact(Guid owner, Guid client, ContactInput input, CancellationToken ct)
    {
        if (input.Id == Guid.Empty || !Occurred(input.Day) || input.FollowUp < input.Day || !Text(input.Summary, 1000) ||
            input.Channel is not ("مكالمة" or "مقابلة" or "رسالة" or "طلب"))
            return Invalid("راجع تفاصيل التواصل وتاريخ المتابعة.");
        if (!await ValidLink(owner, client, input.CaseId, ct)) return Missing();
        if (await db.ClientContacts.AnyAsync(c => c.Id == input.Id, ct)) return Changed();
        var contact = new ClientContact { Id = input.Id, ClientId = client, CaseId = input.CaseId,
            Channel = input.Channel, Summary = input.Summary.Trim(), Day = input.Day };
        if (input.FollowUp is { } followUp)
        {
            var name = await db.Clients.Where(c => c.Id == client && c.LawyerId == owner).Select(c => c.ClientName).SingleAsync(ct);
            contact.TaskId = Guid.NewGuid();
            db.LawyerTasks.Add(new LawyerTask { Id = contact.TaskId.Value, LawyerId = owner, ClientId = client,
                CaseId = input.CaseId, Title = "متابعة " + (name.Length > 160 ? name[..160] : name),
                Date = followUp.ToDateTime(TimeOnly.MinValue), Notes = contact.Summary });
        }
        db.ClientContacts.Add(contact);
        return await Save(ct);
    }
}

internal static class OfficeDates
{
    internal static readonly TimeZoneInfo Cairo = TimeZoneInfo.FindSystemTimeZoneById("Africa/Cairo");
    internal static DateOnly Today => Day(DateTimeOffset.UtcNow);
    internal static DateOnly Day(DateTimeOffset instant) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(instant, Cairo).Date);
    internal static DateTime UtcStart(DateOnly day)
    {
        var midnight = day.ToDateTime(TimeOnly.MinValue);
        return TimeZoneInfo.ConvertTimeToUtc(Cairo.IsInvalidTime(midnight) ? midnight.AddHours(1) : midnight, Cairo);
    }
}
