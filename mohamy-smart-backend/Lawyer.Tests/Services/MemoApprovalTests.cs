using System.Text.Json;
using Lawyer.Core.Models;
using Microsoft.AspNetCore.Identity;
using FluentAssertions;
using Lawyer.Application.Dtos.Workflows;
using Lawyer.Application.IServices;
using Lawyer.Application.Services.SmartAnalysis;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Infrastructure.Persistence.Repositories;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;

namespace Lawyer.Tests.Services;

public class MemoApprovalTests
{
    [Theory]
    [InlineData(AiJobStatus.Processing)]
    [InlineData(AiJobStatus.Failed)]
    public async Task Summary_keeps_the_previous_memo_when_regeneration_has_only_a_checkpoint(AiJobStatus regenerationStatus)
    {
        using var fixture = new WorkflowLifecycleTestFixture();
        var caseId = Guid.NewGuid();
        var previous = await fixture.SeedAiJobAsync(caseId, AiStepType.DefenseMemoDraft, AiJobStatus.Completed);
        var savedAt = new DateTime(2026, 12, 9, 8, 0, 0, DateTimeKind.Utc);
        previous.CreatedAt = savedAt.AddMinutes(-2);
        previous.CompletedAt = savedAt;
        previous.ResultJson = JsonSerializer.Serialize(new { memoHtml = "<p>آخر مسودة محفوظة</p>", isApproved = true });
        fixture.DbContext.AiJobs.Add(new AiJob
        {
            CaseId = caseId,
            StepType = AiStepType.DefenseMemoDraft,
            Status = regenerationStatus,
            CreatedAt = savedAt.AddMinutes(1),
            ResultJson = JsonSerializer.Serialize(new { schemaVersion = 1, defenseSections = Array.Empty<object>() })
        });
        await fixture.DbContext.SaveChangesAsync();

        var users = new Mock<UserManager<ApplicationUser>>(Mock.Of<IUserStore<ApplicationUser>>(),
            null!, null!, null!, null!, null!, null!, null!, null!).Object;
        var access = new Mock<ICaseAccessValidator>();
        access.Setup(x => x.ValidateAsync(caseId, "owner", false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<bool>.Success(data: true));
        var service = new CaseSummaryService(new UnitOfWork(fixture.DbContext, users),
            NullLogger<CaseSummaryService>.Instance, access.Object, Mock.Of<IHostEnvironment>());

        var result = await service.GetCaseSmartAnalysisSummaryAsync(caseId, "owner", default);

        result.Succeeded.Should().BeTrue();
        result.Data!.DefenseMemoDraft.Should().Be(previous.ResultJson);
        result.Data.IsMemoApproved.Should().BeTrue();
        result.Data.LastSavedAt.Should().Be(savedAt);
    }

    [Fact]
    public async Task Summary_reports_when_the_latest_content_was_saved_while_new_generation_is_queued()
    {
        using var fixture = new WorkflowLifecycleTestFixture();
        var caseId = Guid.NewGuid();
        var queued = await fixture.SeedAiJobAsync(caseId, AiStepType.DefenseMemoDraft, AiJobStatus.Queued);
        var earlier = new DateTime(2026, 11, 8, 10, 0, 0, DateTimeKind.Utc);
        var latest = earlier.AddHours(3);
        queued.CreatedAt = latest.AddHours(1);
        fixture.DbContext.AddRange(
            new FactAnalysis { CaseId = caseId, Created = earlier, Updated = earlier },
            new FinalPrayer { CaseId = caseId, Created = earlier, Updated = latest });
        await fixture.DbContext.SaveChangesAsync();

        var users = new Mock<UserManager<ApplicationUser>>(Mock.Of<IUserStore<ApplicationUser>>(),
            null!, null!, null!, null!, null!, null!, null!, null!).Object;
        var access = new Mock<ICaseAccessValidator>();
        access.Setup(x => x.ValidateAsync(caseId, "owner", false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<bool>.Success(data: true));
        var service = new CaseSummaryService(new UnitOfWork(fixture.DbContext, users),
            NullLogger<CaseSummaryService>.Instance, access.Object, Mock.Of<IHostEnvironment>());

        var result = await service.GetCaseSmartAnalysisSummaryAsync(caseId, "owner", default);

        result.Succeeded.Should().BeTrue();
        result.Data!.LatestContentSavedAt.Should().Be(latest);
    }

    [Fact]
    public async Task Approval_is_repeatable_and_later_edits_leave_the_approved_copy_intact()
    {
        using var fixture = new WorkflowLifecycleTestFixture();
        var caseId = Guid.NewGuid();
        await fixture.SeedAiJobAsync(caseId, AiStepType.DefenseMemoDraft, AiJobStatus.Completed);
        var users = new Mock<UserManager<ApplicationUser>>(Mock.Of<IUserStore<ApplicationUser>>(),
            null!, null!, null!, null!, null!, null!, null!, null!).Object;
        var unit = new UnitOfWork(fixture.DbContext, users);
        var access = new Mock<ICaseAccessValidator>();
        access.Setup(x => x.ValidateAsync(caseId, "owner", false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<bool>.Success(data: true));
        var service = new DraftAutoSaveService(unit, NullLogger<DraftAutoSaveService>.Instance, access.Object);
        var approval = new SaveWorkflowDraftRequest { Payload = JsonSerializer.SerializeToElement(new { memoHtml = "version one", appliedReview = "review/v1", isApproved = true, outputs = new Dictionary<string, string> { ["5"] = "uncorrected" } }) };
        var first = await service.SaveDraftAsync(caseId, 5, approval, "owner", default);
        first.Succeeded.Should().BeTrue();
        var retry = await service.SaveDraftAsync(caseId, 5, approval, "owner", default);
        retry.Succeeded.Should().BeTrue();
        var snapshot = await fixture.DbContext.WorkflowSnapshots.SingleAsync();
        snapshot.OutputsJson.Should().Contain("version one").And.NotContain("uncorrected");
        var edit = await service.SaveDraftAsync(caseId, 5, new SaveWorkflowDraftRequest { Payload = "version two" }, "owner", default);
        edit.Succeeded.Should().BeTrue();
        var job = await fixture.DbContext.AiJobs.SingleAsync();
        using var result = JsonDocument.Parse(job.ResultJson!);
        result.RootElement.GetProperty("appliedReview").GetString().Should().Be("review/v1");
        result.RootElement.GetProperty("isApproved").GetBoolean().Should().BeFalse();
        (await fixture.DbContext.WorkflowSnapshots.SingleAsync()).OutputsJson.Should().Be(snapshot.OutputsJson);
    }
}
