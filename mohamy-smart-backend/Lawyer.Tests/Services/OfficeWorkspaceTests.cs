using System.Net;
using System.Text;
using System.Text.Json;
using Lawyer.Application.Common;
using Lawyer.Application.Dtos.Contracts;
using Lawyer.Application.Dtos.Documents;
using Lawyer.Application.Services;
using Lawyer.Controllers;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Lawyer.Core.Models.Agenda;
using Lawyer.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using LawyerProfile = Lawyer.Core.Models.Lawyer;

namespace Lawyer.Tests.Services;

public class OfficeWorkspaceTests
{
    private static AppDbContext OpenDatabase() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private static IUnitOfWork UsingDatabase(AppDbContext context)
    {
        var work = new Mock<IUnitOfWork>();
        work.Setup(x => x.Repository<Case>()).Returns(new GenericRepository<Case>(context));
        work.Setup(x => x.Repository<Client>()).Returns(new GenericRepository<Client>(context));
        work.Setup(x => x.Repository<LegalContract>()).Returns(new GenericRepository<LegalContract>(context));
        work.Setup(x => x.Repository<LawyerProfile>()).Returns(new GenericRepository<LawyerProfile>(context));
        work.Setup(x => x.Repository<CaseSourceDocument>()).Returns(new GenericRepository<CaseSourceDocument>(context));
        work.Setup(x => x.Repository<OfficeContractTemplate>()).Returns(new GenericRepository<OfficeContractTemplate>(context));
        work.Setup(x => x.SaveChangesAsync(It.IsAny<CancellationToken>())).Returns((CancellationToken token) => context.SaveChangesAsync(token));
        return work.Object;
    }

    [Fact]
    public async Task Recent_active_cases_are_filtered_before_pagination()
    {
        await using var db = OpenDatabase();
        var lawyer = Guid.NewGuid();
        var type = new CaseType { Title = "مدني" };
        db.AddRange(Enumerable.Range(0,11).Select(i => new Case {
            LawyerId = lawyer, Title = "ملف " + i, Number = i.ToString(), CaseType = type,
            Created = DateTime.UtcNow.AddDays(-i), IsActive = i == 10
        }));
        await db.SaveChangesAsync();
        var service = new CaseService(UsingDatabase(db), NullLogger<CaseService>.Instance);
        var page = await service.GetAllAsync(1,10,lawyer,true,null,default);
        page.Data!.Data.Should().ContainSingle().Which.Number.Should().Be("10");
    }

    [Fact]
    public async Task Roll_returns_only_scheduled_sessions_for_the_Cairo_day()
    {
        await using var db = OpenDatabase();
        var lawyer = new LawyerProfile { ApplicationUser = new ApplicationUser { FullName = "محام" } };
        var file = new Case { Number = "1", Title = "ملف", Lawyer = lawyer };
        var midnight = new DateTimeOffset(2026, 12, 12, 22, 0, 0, TimeSpan.Zero);
        SessionAgendaItem Session(int minute, AgendaStatus status = AgendaStatus.Scheduled) =>
            new() { Case = file, CourtName = "محكمة", Date = midnight.AddMinutes(minute), Status = status };
        var first = Session(0);
        db.AddRange(first, Session(-1), Session(1440), Session(1, AgendaStatus.Completed),
            Session(2, AgendaStatus.Cancelled), Session(3, AgendaStatus.Postponed));
        await db.SaveChangesAsync();
        var result = await new AgendaService(db).GetAgendaRollAsync(new DateTime(2026, 12, 13), lawyer.Id);
        result.Data.Should().ContainSingle().Which.Id.Should().Be(first.Id);
    }

    [Fact]
    public async Task Weekly_agenda_returns_case_labels_only_for_the_owning_office()
    {
        await using var db = OpenDatabase();
        var lawyer = Guid.NewGuid();
        var officeCase = new Case { Title = "قضية الاستلام", Number = "١٠٤", LawyerId = lawyer };
        var otherCase = new Case { Title = "قضية مكتب آخر", Number = "٢٠١", LawyerId = Guid.NewGuid() };
        db.AddRange(
            new SessionAgendaItem { Case = officeCase, Title = "جلسة", CourtName = "محكمة القاهرة" },
            new ActionAgendaItem { Case = otherCase, Title = "إجراء" });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var response = await new AgendaService(db).GetAgendaItemsByLawyerIdAsync(lawyer);

        response.Succeeded.Should().BeTrue();
        var appointment = response.Data!.Should().ContainSingle().Which;
        using var payload = JsonDocument.Parse(JsonSerializer.Serialize<AgendaItem>(appointment, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        payload.RootElement.GetProperty("caseTitle").GetString().Should().Be(officeCase.Title);
        payload.RootElement.GetProperty("caseNumber").GetString().Should().Be(officeCase.Number);
        payload.RootElement.GetProperty("type").GetString().Should().Be("Session");
        payload.RootElement.GetProperty("courtName").GetString().Should().Be("محكمة القاهرة");
        payload.RootElement.TryGetProperty("case", out _).Should().BeFalse();
    }

    [Fact]
    public async Task Contract_revisions_persist_and_stale_edits_do_not_overwrite_them()
    {
        await using var db = OpenDatabase();
        var contract = new LegalContract
        {
            Id = Guid.NewGuid(), LawyerId = Guid.NewGuid(), ClientId = Guid.NewGuid(),
            Status = LegalContractStatus.Generated, GeneratedContent = "النص الأول",
        };
        db.Add(contract);
        await db.SaveChangesAsync();
        var service = new LegalContractService(UsingDatabase(db), null!, null!,
            new ConfigurationBuilder().Build(), NullLogger<LegalContractService>.Instance, null!);
        var requested = new ReviseLegalContractDto("النص بعد التعديل", contract.GeneratedContent);
        (await service.ReviseContractAsync(Guid.NewGuid(), contract.Id, requested, default)).Succeeded.Should().BeFalse();
        (await service.ReviseContractAsync(contract.LawyerId, contract.Id, requested, default)).Succeeded.Should().BeTrue();

        db.ChangeTracker.Clear();
        (await service.GetLegalContractDetailsAsync(contract.LawyerId, contract.Id, default)).Data!.GeneratedContent
            .Should().Be("النص بعد التعديل");
        (await service.ReviseContractAsync(contract.LawyerId, contract.Id, requested, default)).Succeeded.Should().BeTrue();
        var conflict = await service.ReviseContractAsync(contract.LawyerId, contract.Id, new("تعديل متأخر", "النص الأول"), default);
        conflict.StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    [Theory]
    [InlineData("lease", "إيجار")]
    [InlineData("imported-type", null)]
    public async Task Contract_list_preserves_client_search_with_or_without_a_catalog_category(string typeCode, string? category)
    {
        await using var db = OpenDatabase();
        var lawyer = Guid.NewGuid();
        var client = new Client { Id = Guid.NewGuid(), LawyerId = lawyer, ClientName = "أحمد حسن" };
        var contract = new LegalContract
        {
            Id = Guid.NewGuid(), LawyerId = lawyer, ClientId = client.Id,
            ContractTypeCode = typeCode, ContractTypeName = "عقد إيجار محل", Status = LegalContractStatus.Generated,
        };
        db.AddRange(client, contract);
        await db.SaveChangesAsync();
        var service = new LegalContractService(UsingDatabase(db), null!, null!,
            new ConfigurationBuilder().Build(), NullLogger<LegalContractService>.Instance, null!);

        var response = await service.GetLegalContractsAsync(lawyer, 1, 10, default, "أحمد");

        var summary = response.Data!.Data.Should().ContainSingle().Which;
        summary.ContractId.Should().Be(contract.Id);
        summary.ContractType.Should().Be(contract.ContractTypeName);
        summary.CategoryLabel.Should().Be(category);
        summary.ClientName.Should().Be(client.ClientName);
    }

    [Fact]
    public async Task Saved_templates_are_reusable_and_visible_only_in_the_owning_office()
    {
        await using var db = OpenDatabase();
        var lawyer = Guid.NewGuid();
        var other = Guid.NewGuid();
        var service = new LegalContractService(UsingDatabase(db), null!, null!,
            new ConfigurationBuilder().Build(), NullLogger<LegalContractService>.Instance, null!);
        var request = new SaveOfficeContractTemplateDto("صيغة المكتب", "lease", "بنود المكتب");
        var first = await service.SaveOfficeTemplateAsync(lawyer, request, default);
        var repeated = await service.SaveOfficeTemplateAsync(lawyer, request, default);
        first.Data!.Id.Should().Be(repeated.Data!.Id);
        (await service.GetOfficeTemplatesAsync(lawyer, default)).Data!.Single().Clauses.Should().Be(request.Clauses);
        (await service.GetOfficeTemplatesAsync(other, default)).Data!.Should().NotContain(item => item.Id == first.Data.Id);
    }

    [Fact]
    public async Task Documents_remain_on_the_case_and_retries_do_not_duplicate_the_attachment()
    {
        await using var db = OpenDatabase();
        var lawyer = Guid.NewGuid();
        var other = Guid.NewGuid();
        var record = new Case { Title = "قضية", LawyerId = lawyer, IsActive = true };
        db.Add(record);
        await db.SaveChangesAsync();

        var unitOfWork = UsingDatabase(db);
        var service = new DocumentWorkspaceService(unitOfWork);
        var cases = new CaseService(unitOfWork, NullLogger<CaseService>.Instance);
        byte[] attachment = "%PDF-1.7"u8.ToArray();
        (await service.AttachFileAsync(other, record.Id, "خطاب.pdf", attachment, default)).Succeeded.Should().BeFalse();
        var attached = await service.AttachFileAsync(lawyer, record.Id, "خطاب.pdf", attachment, default);
        (await service.AttachFileAsync(lawyer, record.Id, "خطاب.pdf", attachment, default)).Data.Should().Be(attached.Data);
        var reviewedPages = new[] { new ReviewedDocumentDto("الإقرار", "image", "نص مراجع", 1, 1, null) };
        (await cases.AppendFactsAsync(record.Id, "واقعة جديدة", lawyer, default, reviewedPages)).Succeeded.Should().BeTrue();

        db.ChangeTracker.Clear();
        (await cases.AppendFactsAsync(record.Id, "واقعة جديدة", lawyer, default, reviewedPages)).Succeeded.Should().BeTrue();
        var onlyOwned = await service.GetDocumentsAsync(lawyer, record.Id, "", 1, 10, default);
        onlyOwned.Data!.TotalRecords.Should().Be(2);
        (await service.GetDocumentsAsync(lawyer, record.Id, "", 1, 10, default, "مراجع")).Data!.TotalRecords.Should().Be(1);
        (await service.GetDocumentsAsync(lawyer, record.Id, "", 1, 10, default, "خطاب")).Data!.TotalRecords.Should().Be(1);
        (await service.GetDocumentsAsync(other, record.Id, "", 1, 10, default, "مراجع")).Data!.TotalRecords.Should().Be(0);
        (await service.GetDocumentsAsync(lawyer, Guid.NewGuid(), "", 1, 10, default, "خطاب")).Data!.TotalRecords.Should().Be(0);
        (await service.GetDocumentsAsync(other, record.Id, "", 1, 10, default)).Data!.TotalRecords.Should().Be(0);
        (await service.GetDocumentAsync(other, attached.Data, default)).Should().BeNull();
        (await service.GetDocumentAsync(lawyer, attached.Data, default))!.Content.Should().Equal(attachment);
    }

    [Fact]
    public async Task Only_the_owning_office_can_read_the_full_reviewed_text_alongside_the_original_image()
    {
        await using var db = OpenDatabase();
        var owner = new LawyerProfile { Id = Guid.NewGuid(), ApplicationUserId = Guid.NewGuid() };
        var other = new LawyerProfile { Id = Guid.NewGuid(), ApplicationUserId = Guid.NewGuid() };
        var reviewedText = new string('س', 250) + "\nده النص بعد المراجعة";
        var document = new CaseSourceDocument
        {
            Case = new Case { Title = "قضية الاستلام", LawyerId = owner.Id },
            Title = "خطاب.jpg", FileType = "image", SourceType = "ocr", PageNumber = 2,
            ContentType = "image/jpeg", Content = [0xff, 0xd8, 0xff, 0xd9], ReviewedText = reviewedText,
        };
        db.AddRange(owner, other, document);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var unitOfWork = UsingDatabase(db);
        DocumentsController ForProfile(LawyerProfile profile)
        {
            var context = new Mock<IUserContextProvider>();
            context.Setup(x => x.GetCurrentContext()).Returns(new UserContext { IsLawyer = true, UserId = profile.ApplicationUserId });
            return new DocumentsController(new DocumentWorkspaceService(unitOfWork), new LawyerIdResolver(unitOfWork), context.Object)
            {
                ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
            };
        }

        var ownedDocuments = ForProfile(owner);
        var original = (await ownedDocuments.GetContent(document.Id, default)).Should().BeOfType<FileContentResult>().Subject;
        original.ContentType.Should().Be("image/jpeg");
        original.FileContents.Should().Equal(document.Content!);
        var text = (await ownedDocuments.GetContent(document.Id, default, "text")).Should().BeOfType<FileContentResult>().Subject;
        text.ContentType.Should().Be("text/plain; charset=utf-8");
        Encoding.UTF8.GetString(text.FileContents).Should().Be(reviewedText);
        (await ForProfile(other).GetContent(document.Id, default, "text")).Should().BeOfType<NotFoundResult>();
    }
}
