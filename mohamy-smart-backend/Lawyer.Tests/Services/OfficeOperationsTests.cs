using System.Net;
using System.Security.Claims;
using Lawyer.Application.Services;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Microsoft.Extensions.Logging.Abstractions;
using Lawyer.Core.Models;
using Lawyer.Core.Models.Agenda;
using Lawyer.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Tests.Services;

public class OfficeOperationsTests
{
    private readonly Guid owner = Guid.NewGuid(), actor = Guid.NewGuid(), other = Guid.NewGuid();
    private static readonly DateTimeOffset Now = DateTimeOffset.Parse("2026-12-11T22:30Z");
    private static readonly DateOnly Today = new(2026, 12, 12);
    private AppDbContext Open()
    {
        var http = new HttpContextAccessor { HttpContext = new DefaultHttpContext() };
        http.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(new[] {
            new Claim(ClaimTypes.NameIdentifier, actor.ToString()), new Claim(ClaimTypes.Role, "Lawyer")
        }, "test"));
        return new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).AddInterceptors(new AuditInterceptor(http)).Options);
    }

    [Fact]
    public async Task Compact_board_defers_closed_work_and_export_keeps_other_offices_private()
    {
        await using var db = Open();
        var service = new OfficeOperationsService(db);
        for (var i = 0; i < 83; ++i)
            db.LawyerTasks.Add(new LawyerTask { LawyerId = owner, Date = Now.Date, Title = "mine" + i, CompletedAt = Now });
        db.LawyerTasks.Add(new LawyerTask { LawyerId = other, Date = Now.Date, Title = "private-other", CompletedAt = Now });
        await db.SaveChangesAsync();
        var board = await service.Board(owner, Now, default, compact:true);
        board.CompletedCount.Should().Be(83);
        board.Tasks.Should().BeEmpty();
        var ids = new HashSet<Guid>();
        foreach (var page in new[] {1,2,3})
        {
            var items = (List<OfficeTaskRow>)await service.Archive(owner,"completed",page,default);
            items.Count.Should().Be(page == 3 ? 3 : 40);
            ids.UnionWith(items.Select(i => i.Id));
        }
        ids.Count.Should().Be(83);
        (await service.History(other, actor, 1, default)).Should().ContainSingle().Which.Label.Should().Be("private-other");
        var export = System.Text.Json.JsonSerializer.Serialize(await service.Export(owner, actor, default));
        export.Should().Contain("mine82").And.NotContain("private-other");
    }

    [Fact]
    public async Task Priorities_count_open_tasks_in_Cairo_and_keep_legal_deadlines_first()
    {
        await using var db = Open();
        var service = new OfficeOperationsService(db);
        foreach (var offset in new[] { -3, -2, -1, 0, 1 })
            (await service.AddTask(owner, new OfficeTaskInput("مهمة " + offset, Today.AddDays(offset), null, null, offset == 0), default)).Succeeded.Should().BeTrue();
        await service.AddTask(other, new OfficeTaskInput("آخر", Today, null, null), default);
        var summary = await service.Priorities(owner, Now, default);
        (summary.Late, summary.Today).Should().Be((3, 1));
        summary.Items.Select(t => t.Title).Should().Equal("مهمة 0", "مهمة -3", "مهمة -2");
    }

    [Fact]
    public async Task Tasks_check_case_ownership_version_and_keep_reversible_completion_history()
    {
        await using var db = Open();
        var file = new Case { LawyerId = owner, Title = "ملف تجريبي" };
        db.Add(file);
        await db.SaveChangesAsync();
        var service = new OfficeOperationsService(db);
        var input = new OfficeTaskInput("مراجعة", Today, file.Id, "private");
        (await service.AddTask(other, input, default)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await service.AddTask(owner, input, default)).Succeeded.Should().BeTrue();
        db.ChangeTracker.Clear();
        var task = (await service.Board(owner, Now, default)).Tasks.Single();
        task.CaseTitle.Should().Be(file.Title);
        (await service.CaseTasks(owner, file.Id, default)).Should().ContainSingle();
        (await service.CaseTasks(other, file.Id, default)).Should().BeEmpty();
        var done = new OfficeTaskChange(Convert.ToBase64String(task.Version), true, null);
        (await service.UpdateTask(other, task.Id, done, default)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await service.UpdateTask(owner, task.Id, done with { Version = "stale" }, default)).StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await service.UpdateTask(owner, task.Id, done, default)).Succeeded.Should().BeTrue();
        (await service.DueCount(owner, Now, default)).Should().Be(0);
        (await service.CaseTasks(owner, file.Id, default)).Should().BeEmpty();
        (await service.UpdateTask(owner, task.Id, done with { Completed = false }, default)).Succeeded.Should().BeTrue();
        (await service.DueCount(owner, Now, default)).Should().Be(1);
        (await service.UpdateTask(owner, task.Id, new(done.Version, false, Today.AddDays(1)), default)).Succeeded.Should().BeTrue();
        (await service.DueCount(owner, Now, default)).Should().Be(0);
        (await service.History(owner, other, 1, default)).Should().BeEmpty();
        var log = await service.History(owner, actor, 1, default);
        log.Where(a => a.RecordId == task.Id).Select(a => a.Operation)
            .Should().BeEquivalentTo("إضافة", "إنجاز", "إعادة فتح", "تغيير الموعد");
        log.Should().OnlyContain(a => a.Label != "private");
    }

    [Fact]
    public async Task Legacy_task_archive_removes_the_item_from_board_without_claiming_it_was_completed()
    {
        await using var db = Open();
        var task = new LawyerTask { LawyerId = owner, Date = Now.Date, Title = "استلام" };
        db.Add(task);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var work = new Mock<IUnitOfWork>();
        work.Setup(x => x.Repository<LawyerTask>()).Returns(new GenericRepository<LawyerTask>(db));
        work.Setup(x => x.SaveChangesAsync(It.IsAny<CancellationToken>())).Returns((CancellationToken token) => db.SaveChangesAsync(token));
        var legacy = new LawyerTaskService(work.Object, NullLogger<LawyerTaskService>.Instance);
        (await legacy.DeleteAsync(task.Id, true, owner, default)).Succeeded.Should().BeTrue();
        db.ChangeTracker.Clear();
        var service = new OfficeOperationsService(db);
        (await service.Board(owner, Now, default)).Tasks.Should().BeEmpty();
        db.LawyerTasks.Single().CompletedAt.Should().BeNull();
        (await service.History(owner, actor, 1, default)).Should().Contain(e => e.Operation == "أرشفة");
    }

    [Fact]
    public async Task Reminders_are_owner_scoped_and_closed_records_leave_the_queue()
    {
        await using var db = Open();
        var client = new Client { LawyerId = owner };
        var paper = new ProcessServerPaper { LawyerId = owner, Client = client, Status = ProcessServerPaperStatus.Pending };
        var poa = new PowerOfAttorney { Client = client };
        var general = new PowerOfAttorney { LawyerId = owner, ReminderEndDate = Today.AddDays(10) };
        db.AddRange(paper, poa, general);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var service = new OfficeOperationsService(db);
        foreach (var (kind, id) in new[] { ("paperFollowUp", paper.Id), ("poaEnd", poa.Id) })
        {
            var input = new ReminderChange(null, Today);
            (await service.SetReminder(other, kind, id, input, default)).StatusCode.Should().Be(HttpStatusCode.NotFound);
            (await service.SetReminder(owner, kind, id, input, default)).Succeeded.Should().BeTrue();
            (await service.SetReminder(owner, kind, id, input, default)).StatusCode.Should().Be(HttpStatusCode.Conflict);
        }
        (await service.Reminders(other, default)).Should().BeEmpty();
        (await service.Reminders(owner, default)).Should().HaveCount(3);
        (await service.DueCount(owner, Now, default)).Should().Be(2);
        db.ProcessServerPapers.Single().Status = ProcessServerPaperStatus.Served;
        db.PowerOfAttorneys.Single(p => p.Id == poa.Id).IsCanceled = true;
        await db.SaveChangesAsync();
        (await service.DueCount(owner, Now, default)).Should().Be(0);
        (await service.Reminders(owner, default)).Should().ContainSingle();
        db.ProcessServerPapers.Single().Status = ProcessServerPaperStatus.Failed;
        await db.SaveChangesAsync();
        (await service.DueCount(owner, Now, default)).Should().Be(1);
        (await service.Board(owner, Now, default)).FailedPapers.Single().Id.Should().Be(paper.Id);
        (await service.Board(other, Now, default)).FailedPapers.Should().BeEmpty();
    }

    [Fact]
    public async Task Board_respects_Cairo_day_week_status_office_and_month_boundaries()
    {
        await using var db = Open();
        var client = new Client { LawyerId = owner };
        var file = new Case { LawyerId = owner, Client = client, Court = "القاهرة" };
        var foreign = new Case { LawyerId = other };
        db.AddRange(new Case { LawyerId = owner, Status = CaseStatus.Closed },
            new SessionAgendaItem { Case = file, Date = Now },
            new SessionAgendaItem { Case = file, Date = Now.AddDays(7) },
            new SessionAgendaItem { Case = file, Date = Now, Status = AgendaStatus.Cancelled },
            new SessionAgendaItem { Case = foreign, Date = Now },
            new ClientTransaction { Client = client, Amount = 60, TransactionDate = Now.Date },
            new ClientTransaction { Client = client, Amount = 20, Type = TransactionType.Expense, TransactionDate = Now.Date },
            new ClientTransaction { Client = client, Amount = 90, TransactionDate = Now.Date.AddMonths(-1) },
            new ClientTransaction { Client = new Client { LawyerId = other }, Amount = 300, TransactionDate = Now.Date });
        await db.SaveChangesAsync();
        var board = await new OfficeOperationsService(db).Board(owner, Now, default);
        board.Today.Should().Be(Today);
        board.Agenda.Should().ContainSingle().Which.CaseId.Should().Be(file.Id);
        board.Gaps.Should().ContainSingle().Which.Facts.Should().BeTrue();
        board.Income.Should().Be(60);
        board.Expense.Should().Be(20);
    }

    [Fact]
    public async Task Installments_partial_payment_and_linked_income_share_one_ledger()
    {
        await using var db = Open();
        var client = new Client { LawyerId = owner, ClientName = "موكل" };
        var file = new Case { Client = client, LawyerId = owner };
        var old = new ClientTransaction { Client = client, Amount = 12.25m, TransactionDate = Now.Date };
        db.AddRange(file, old);
        await db.SaveChangesAsync();
        var service = new OfficeRegisterService(db);
        var id = Guid.NewGuid();
        var input = new AgreementInput(id, "أتعاب", file.Id, 100, [new(Today, 40), new(Today.AddMonths(1), 60)]);
        (await service.Agreement(other, client.Id, input, default)).Succeeded.Should().BeFalse();
        (await service.Agreement(owner, client.Id, input with { Total = 110 }, default)).Succeeded.Should().BeFalse();
        (await service.Agreement(owner, client.Id, input, default)).Succeeded.Should().BeTrue();
        var link = new PaymentInput(old.Id, DateOnly.FromDateTime(Now.Date), old.Amount, 0, true);
        (await service.Collect(other, client.Id, id, link, default)).Succeeded.Should().BeFalse();
        (await service.Collect(owner, client.Id, id, link, default)).Succeeded.Should().BeTrue();
        (await service.Collect(owner, client.Id, id, link, default)).Succeeded.Should().BeTrue();
        var pay = new PaymentInput(Guid.NewGuid(), Today, 27.75m, 12.25m);
        (await service.Collect(owner, client.Id, id, pay with { Amount = 28 }, default)).Succeeded.Should().BeFalse();
        (await service.Collect(owner, client.Id, id, pay with { ExpectedPaid = 0 }, default)).StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await service.Collect(owner, client.Id, id, pay, default)).Succeeded.Should().BeTrue();
        (await service.Collect(owner, client.Id, id, pay, default)).Succeeded.Should().BeTrue();
        await service.Cash(owner, new(Guid.NewGuid(), Today, "Expense", 5, "مستلزمات"), default);
        await service.Cash(other, new(Guid.NewGuid(), Today, "Income", 900, "خارج المكتب"), default);
        db.ChangeTracker.Clear();
        var register = (await service.Get(owner, client.Id, "money", default)).Data!;
        register.Fees.Sum(f => f.Paid).Should().Be(40);
        register.Ledger.Should().HaveCount(2);
        (await service.Get(other, client.Id, "money", default)).Succeeded.Should().BeFalse();
        var report = await new OfficeReports(db).Summary(owner, Today.AddDays(-1), Today, default);
        report.Income.Should().Be(40);
        report.Collected.Should().Be(40);
        report.Outstanding.Should().Be(60);
        report.Expense.Should().Be(5);
        var caseSummary = await new OfficeReports(db).CaseSummary(owner, file.Id, default);
        caseSummary!.Paid.Should().Be(40);
        caseSummary.Agreed.Should().Be(100);
        (await new OfficeReports(db).CaseSummary(other, file.Id, default)).Should().BeNull();
        var board = await new OfficeOperationsService(db).Board(owner, Now, default);
        board.Dues.Single().Balance.Should().Be(60);
        board.Expense.Should().Be(5);
    }

    [Fact]
    public async Task Custody_return_writes_one_handoff_and_clears_reminder()
    {
        await using var db = Open();
        var client = new Client { LawyerId = owner };
        db.Add(client);
        await db.SaveChangesAsync();
        var service = new OfficeRegisterService(db);
        var doc = new OriginalInput(Guid.NewGuid(), Today, "عقد", "خزينة", "موكل", Today);
        (await service.Receive(owner, client.Id, doc, default)).Succeeded.Should().BeTrue();
        var ops = new OfficeOperationsService(db);
        (await ops.DueCount(owner, Now, default)).Should().Be(1);
        (await service.Return(other, client.Id, doc.Id, new(Today,"أحمد"), default)).Succeeded.Should().BeFalse();
        (await service.Return(owner, client.Id, doc.Id, new(Today.AddDays(-1),"أحمد"), default)).Succeeded.Should().BeFalse();
        (await service.Return(owner, client.Id, doc.Id, new(Today,"أحمد"), default)).Succeeded.Should().BeTrue();
        (await service.Return(owner, client.Id, doc.Id, new(Today,"أحمد"), default)).Succeeded.Should().BeFalse();
        (await ops.DueCount(owner, Now, default)).Should().Be(0);
        db.DocumentHandoffs.Count().Should().Be(1);
    }

    [Fact]
    public async Task Contact_creates_one_followup_and_ends_inactivity_only_on_its_file()
    {
        await using var db = Open();
        var client = new Client { LawyerId = owner };
        var old = Now.UtcDateTime.AddDays(-50);
        var file = new Case { LawyerId = owner, Client = client, Updated = old, Created = old };
        var quiet = new Case { LawyerId = owner, Updated = old, Created = old };
        db.AddRange(file, quiet);
        await db.SaveChangesAsync();
        var service = new OfficeRegisterService(db);
        var input = new ContactInput(Guid.NewGuid(), Today, "مكالمة", "استلام الأصل", file.Id, Today.AddDays(1));
        (await service.Contact(owner, client.Id, input with { CaseId = quiet.Id }, default)).Succeeded.Should().BeFalse();
        (await service.Contact(owner, client.Id, input, default)).Succeeded.Should().BeTrue();
        (await service.Contact(owner, client.Id, input, default)).Succeeded.Should().BeFalse();
        (await service.Get(owner, null, "contacts", default)).Data!.Contacts.Single().TaskId.Should().Be(db.LawyerTasks.Single().Id);
        var board = await new OfficeOperationsService(db).Board(owner, Now, default);
        board.Stale.Single().Id.Should().Be(quiet.Id);
    }

    [Fact]
    public async Task Hearing_status_drives_one_follow_up_and_advance_alerts()
    {
        await using var db = Open();
        var file = new Case { LawyerId = owner };
        var session = new SessionAgendaItem { Case = file, Date = Now.AddMinutes(20), Title = "جلسة" };
        db.AddRange(session, new SessionAgendaItem { Case = file, Date = Now.AddDays(1) });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var alerts = await new OfficeReports(db).Alerts(owner, Now, 0, default);
        alerts.Soon.Should().Be(1);
        alerts.Tomorrow.Should().Be(1);
        alerts.Next.Should().Be(session.Date);
        var empty = await new OfficeReports(db).Alerts(Guid.NewGuid(), Now, null, default);
        empty.Should().Be(new OfficeAlerts(null, 0, 0, null));
        var service = new AgendaService(db);
        foreach (var status in new[] { AgendaStatus.Postponed, AgendaStatus.Completed, AgendaStatus.Completed })
        {
            session.Status = status;
            (await service.UpdateAgendaItemAsync(session.Id, session)).Succeeded.Should().BeTrue();
        }
        db.LawyerTasks.Single().CaseId.Should().Be(file.Id);
        session.Status = AgendaStatus.Cancelled;
        await service.UpdateAgendaItemAsync(session.Id, session);
        db.LawyerTasks.Single().IsActive.Should().BeFalse();
    }

    [Fact]
    public async Task Voiding_a_receipt_restores_the_balance_once_and_trust_is_separate()
    {
        await using var db = Open();
        var client = new Client { LawyerId = owner };
        db.Add(client);
        await db.SaveChangesAsync();
        var service = new OfficeRegisterService(db);
        var day = new DateOnly(2025, 2, 1);
        var fee = Guid.NewGuid();
        var receipt = Guid.NewGuid();
        (await service.Agreement(owner, client.Id,new(fee,"اتفاق",null,500,[new(day,500)]),default)).Succeeded.Should().BeTrue();
        (await service.Collect(owner,client.Id,fee,new(receipt,day,220,0),default)).Succeeded.Should().BeTrue();
        (await service.Cash(owner,new(Guid.NewGuid(),day,"Income",600,"أمانة",client.Id,"Bank","Trust"),default)).Succeeded.Should().BeTrue();
        (await new OfficeReports(db).Summary(owner,day,day,default)).Income.Should().Be(220);
        (await service.Void(other,receipt,new("تصحيح"),default)).Succeeded.Should().BeFalse();
        (await service.Void(owner,receipt,new("تصحيح"),default)).Succeeded.Should().BeTrue();
        (await service.Void(owner,receipt,new("تكرار"),default)).Succeeded.Should().BeFalse();
        var summary = await new OfficeReports(db).Summary(owner,day,day,default);
        summary.Income.Should().Be(0);
        summary.Outstanding.Should().Be(500);
        (await service.Cash(owner,new(Guid.NewGuid(),day,"Expense",601,"رد",client.Id,"Bank","Trust"),default)).Succeeded.Should().BeFalse();
    }

    [Fact]
    public async Task Hearing_decision_writes_one_next_session_and_one_task_under_the_same_case()
    {
        await using var db = Open();
        var hearing = new SessionAgendaItem { Case = new Case {LawyerId = owner}, Date = DateTimeOffset.UtcNow.AddDays(-1), Title = "جلسة" };
        db.Add(hearing);
        await db.SaveChangesAsync();
        var service = new OfficePractice(db);
        var day = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(7));
        var result = new SessionResult("تأجيل","للمستندات",day,new TimeOnly(10,30),"تحضير المستندات");
        (await service.Finish(other,hearing.Id,result,default)).Succeeded.Should().BeFalse();
        (await service.Finish(owner,hearing.Id,result,default)).Succeeded.Should().BeTrue();
        (await service.Finish(owner,hearing.Id,result,default)).Succeeded.Should().BeFalse();
        db.AgendaItems.Count().Should().Be(2);
        db.LawyerTasks.Single().Date.Should().Be(day.AddDays(-1).ToDateTime(TimeOnly.MinValue));
        (await service.Timeline(other,hearing.CaseId,default)).Should().BeEmpty();
        (await service.Timeline(owner,hearing.CaseId,default)).Should().Contain(e => e.Description.Contains("للمستندات"));
    }


    [Fact]
    public async Task Refund_is_a_new_entry_and_cannot_be_repeated_or_cancelled_again()
    {
        await using var db = Open();
        var person = new Client {LawyerId = owner};
        db.Add(person);
        await db.SaveChangesAsync();
        var records = new OfficeRegisterService(db);
        var receipt = Guid.NewGuid();
        var day = new DateOnly(2025,1,1);
        (await records.Cash(owner,new(receipt,day,"Income",90,"دفعة",person.Id),default)).Succeeded.Should().BeTrue();
        (await records.Void(owner,receipt,new("رد المبلغ",true),default)).Succeeded.Should().BeTrue();
        (await records.Void(owner,receipt,new("رد ثان",true),default)).Succeeded.Should().BeFalse();
        db.ClientTransactions.Sum(t => t.Amount).Should().Be(0);
        db.ClientTransactions.Count().Should().Be(2);
        (await new OfficeReports(db).Summary(owner,day,day,default)).Income.Should().Be(90);
    }

    [Fact]
    public async Task Directory_preview_and_reimport_preserve_client_case_links_without_duplicates()
    {
        await using var db = Open();
        db.CaseTypes.Add(new CaseType {Title = "مدني"});
        await db.SaveChangesAsync();
        var service = new OfficePractice(db);
        var data = new Transfer([new("أحمد","01012345678","مطالبة","١٢/٢٠٢٦","القاهرة","مدني","منى")],true);
        (await service.Import(owner,data,default)).Succeeded.Should().BeTrue();
        db.ChangeTracker.Clear();
        db.Clients.Count().Should().Be(0);
        (await service.Import(owner,data with {Preview=false},default)).Succeeded.Should().BeTrue();
        db.ChangeTracker.Clear();
        (await service.Import(owner,data with {Preview=false},default)).Succeeded.Should().BeTrue();
        db.Cases.Single().ClientId.Should().Be(db.Clients.Single().Id);
    }

    [Fact]
    public async Task Morning_reminder_requires_verified_opt_in_and_sends_once_without_case_text()
    {
        await using var db = Open();
        var person = new ApplicationUser {Email = "test@example.test", EmailConfirmed = true, IsActive = true,
            Lawyer = new Core.Models.Lawyer { Id = owner } };
        db.Add(person);
        db.Add(new LawyerTask { LawyerId = owner, Title = "private", Date = Today.ToDateTime(TimeOnly.MinValue) });
        await db.SaveChangesAsync();
        var mail = new Mock<Lawyer.Application.IServices.IEmailService>();
        var job = new OfficeDigest(db,new OfficeOperationsService(db),new OfficeReports(db),new OfficeAccess(db),mail.Object);
        await job.Send(Now,default);
        mail.Invocations.Should().BeEmpty();
        (await job.Set(owner,true,default)).Should().BeTrue();
        await job.Send(Now,default);
        await job.Send(Now,default);
        mail.Invocations.Should().ContainSingle();
        mail.Invocations.Single().Arguments[2].ToString().Should().NotContain("private");
    }
}
