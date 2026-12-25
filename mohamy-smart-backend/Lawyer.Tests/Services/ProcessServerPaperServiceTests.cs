using Lawyer.Application.Common.Interface;
using Lawyer.Application.Dtos.ProcessServerPaper;
using Lawyer.Application.Services;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Tests.Services;

public class ProcessServerPaperServiceTests
{
    [Fact]
    public async Task Updating_status_and_date_persists_both_and_preserves_the_date_when_omitted()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new AppDbContext(options);
        var owner = Guid.NewGuid();
        var client = new Client { LawyerId = owner, ClientName = "موكل" };
        var paper = new ProcessServerPaper
        {
            LawyerId = owner,
            Client = client,
            TargetName = "المطلوب إعلانه",
            PaperType = ProcessServerPaperType.Announcement,
            Status = ProcessServerPaperStatus.InProgress,
        };
        db.Add(paper);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var unitOfWork = new Mock<IUnitOfWork>();
        unitOfWork.Setup(unit => unit.Repository<ProcessServerPaper>()).Returns(new GenericRepository<ProcessServerPaper>(db));
        unitOfWork.Setup(unit => unit.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken token) => db.SaveChangesAsync(token));
        var service = new ProcessServerPaperService(unitOfWork.Object, Mock.Of<IFileUploadService>());
        var servedDate = new DateTime(2026, 12, 9);

        var updated = await service.UpdateAsync(paper.Id, new UpdateProcessServerPaperDto
        {
            Status = ProcessServerPaperStatus.Served,
            ServedDate = servedDate,
            TargetName = paper.TargetName,
        }, owner);
        updated.Succeeded.Should().BeTrue();

        var notesUpdated = await service.UpdateAsync(paper.Id,
            new UpdateProcessServerPaperDto { TargetName = paper.TargetName, Notes = "ملاحظة" }, owner);
        notesUpdated.Succeeded.Should().BeTrue();

        var stored = await db.ProcessServerPapers.AsNoTracking().SingleAsync();
        stored.Status.Should().Be(ProcessServerPaperStatus.Served);
        stored.ServedDate.Should().Be(servedDate);

        notesUpdated.Data!.AttachmentUrl.Should().BeNull();
        db.ProcessServerPapers.Single().AttachmentUrl = "/uploads/process-server-papers/a.pdf";
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        (await service.GetByIdAsync(paper.Id, owner)).Data!.AttachmentUrl.Should().Be($"/api/v1/process-server-papers/{paper.Id}/attachment");
        (await service.GetAllAsync(owner)).Data!.Single().AttachmentUrl.Should().NotContain("/uploads");
    }
}
