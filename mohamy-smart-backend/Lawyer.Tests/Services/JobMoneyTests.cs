using System.Net;
using Hangfire;
using Lawyer.Application.Dtos.AiJobs;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.IServices;
using Lawyer.Application.Services;
using Lawyer.Application.Services.SmartAnalysis;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Tests.Helpers;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

namespace Lawyer.Tests.Services;

/// <summary>A point is charged once for a delivered result and comes back in every other case.</summary>
public class JobMoneyTests : IDisposable
{
    private readonly AiTestOffice _office = new();
    private readonly Mock<IFactAnalysisService> _facts = new();

    public void Dispose() => _office.Dispose();

    private Application.Services.AiJobWorker Worker(AppDbContext db) => new(db, _facts.Object, Mock.Of<IDefenseService>(), Mock.Of<ISmartChatService>(),
        Mock.Of<IPreparingStatementOfClaimsService>(), Mock.Of<IAiJobNotificationService>(), Mock.Of<IAppealBriefService>(),
        Mock.Of<IAdminComplaintService>(), Mock.Of<ILegalWarningService>(), Mock.Of<IRulingAnalysisService>(), Mock.Of<IExecRequestService>(),
        Mock.Of<ICaseOcrService>(), Mock.Of<IAiJobService>(), NullLogger<Application.Services.AiJobWorker>.Instance);

    private AiJobService Jobs(AppDbContext db) => new(db, Mock.Of<IBackgroundJobClient>(), Mock.Of<IAiJobNotificationService>(), _office.Access.Object);

    private void WhenAnalysed(Func<Task>? during = null, bool succeeds = true) => _facts
        .Setup(x => x.AnalyzeCaseFactsAsync(It.IsAny<CaseAnalysisRequestDto>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
        .Returns(async () =>
        {
            if (during != null) await during();
            return succeeds ? Result<CaseAnalysisResultDto>.Success(new CaseAnalysisResultDto())
                : Result<CaseAnalysisResultDto>.Error(HttpStatusCode.BadGateway, "provider failed");
        });

    private void AnalysedTimes(int times) => _facts.Verify(x => x.AnalyzeCaseFactsAsync(
        It.IsAny<CaseAnalysisRequestDto>(), It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Exactly(times));

    private async Task<AiJob> ReadAsync(Guid id) => await _office.Open().AiJobs.AsNoTracking().SingleAsync(x => x.Id == id);

    private async Task LoseWorkerAsync(Guid id, DateTime startedAt, DateTime? createdAt = null)
    {
        var db = _office.Open();
        var job = await db.AiJobs.SingleAsync(x => x.Id == id);
        job.Status = AiJobStatus.Processing;
        job.StartedAt = startedAt;
        if (createdAt != null) job.CreatedAt = createdAt.Value;
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task A_finished_job_is_charged_once_even_when_delivered_again()
    {
        WhenAnalysed();
        var job = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        await _office.ShouldHaveUsedAsync(1, charges: 0);

        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);
        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);

        (await ReadAsync(job.Id)).Status.Should().Be(AiJobStatus.Completed);
        AnalysedTimes(1);
        await _office.ShouldHaveUsedAsync(1, charges: 1);
    }

    [Fact]
    public async Task A_failed_job_gives_the_point_back_once()
    {
        WhenAnalysed(succeeds: false);
        var job = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);

        await Assert.ThrowsAsync<Exception>(() => Worker(_office.Open()).ProcessAsync(job.Id, "{}", default));
        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);

        (await ReadAsync(job.Id)).ChargeState.Should().Be(AiChargeState.Restored);
        AnalysedTimes(1);
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    [Fact]
    public async Task A_job_whose_worker_was_lost_resumes_on_the_same_hold()
    {
        WhenAnalysed();
        var job = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        await LoseWorkerAsync(job.Id, DateTime.UtcNow.AddMinutes(-6));

        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);

        (await ReadAsync(job.Id)).Status.Should().Be(AiJobStatus.Completed);
        await _office.ShouldHaveUsedAsync(1, charges: 1);
    }

    [Fact]
    public async Task A_second_delivery_does_not_run_beside_a_live_worker()
    {
        var job = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        WhenAnalysed(() => Worker(_office.Open()).ProcessAsync(job.Id, "{}", default));

        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);

        AnalysedTimes(1);
        await _office.ShouldHaveUsedAsync(1, charges: 1);
    }

    [Fact]
    public async Task A_worker_that_was_taken_over_drops_its_result_and_only_the_new_one_charges()
    {
        var job = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        // Another server takes the job while the first worker is cut off but still running.
        WhenAnalysed(() => LoseWorkerAsync(job.Id, DateTime.UtcNow.AddSeconds(30)));
        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);

        var afterOldWorker = await ReadAsync(job.Id);
        afterOldWorker.Status.Should().Be(AiJobStatus.Processing);
        afterOldWorker.ResultJson.Should().BeNull();
        await _office.ShouldHaveUsedAsync(1, charges: 0);

        WhenAnalysed();
        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);
        (await ReadAsync(job.Id)).Status.Should().Be(AiJobStatus.Completed);
        await _office.ShouldHaveUsedAsync(1, charges: 1);
    }

    [Fact]
    public async Task A_job_interrupted_for_hours_fails_and_refunds()
    {
        WhenAnalysed();
        var job = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        await LoseWorkerAsync(job.Id, DateTime.UtcNow.AddMinutes(-6), DateTime.UtcNow.AddHours(-3));

        await Assert.ThrowsAsync<TimeoutException>(() => Worker(_office.Open()).ProcessAsync(job.Id, "{}", default));

        (await ReadAsync(job.Id)).Status.Should().Be(AiJobStatus.Failed);
        AnalysedTimes(0);
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    [Theory]
    [InlineData(12, AiJobStatus.Processing, 1)]
    [InlineData(16, AiJobStatus.Failed, 0)]
    public async Task The_time_limit_counts_minutes_without_progress(int minutes, AiJobStatus expected, int used)
    {
        var job = await _office.SubmitHeldJobAsync(AiStepType.DefenseMemoDraft);
        await LoseWorkerAsync(job.Id, DateTime.UtcNow.AddMinutes(-minutes), DateTime.UtcNow.AddMinutes(-60));

        await Jobs(_office.Open()).CleanupStuckJobsAsync(default);

        (await ReadAsync(job.Id)).Status.Should().Be(expected);
        await _office.ShouldHaveUsedAsync(used, charges: 0);
    }

    [Theory]
    [InlineData(AiStepType.FactAnalysis, AiStepType.DefenseMemoDraft)]
    [InlineData(AiStepType.DefenseMemoDraft, AiStepType.FinalRequirements)]
    public async Task A_memo_and_its_sources_cannot_run_together(AiStepType submitted, AiStepType running)
    {
        await _office.SubmitHeldJobAsync(running);

        var result = await Jobs(_office.Open()).SubmitAsync(_office.CaseId, new SubmitAiJobDto(submitted, "{}", null, null, null), "user", default);

        result.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await _office.Open().AiJobs.CountAsync()).Should().Be(1);
        await _office.ShouldHaveUsedAsync(1, charges: 0);
    }

    // ── Starting over ───────────────────────────────────────────────────────

    private async Task<bool> StartOverAsync(string path, AppDbContext db, bool withPoints = true)
    {
        if (path == "defense") return (await _office.Defense(db, withPoints: withPoints).AbandonAnalysisAsync(_office.CaseId, _office.UserId.ToString(), default)).Succeeded;
        var claims = new PreparingStatementOfClaimsService(AiTestOffice.Unit(db), NullLogger<PreparingStatementOfClaimsService>.Instance,
            _office.Providers.Object, new ConfigurationBuilder().Build(), _office.Access.Object, Mock.Of<IAiUsageTrackingService>(),
            new Application.Common.PromptTemplateCache("/none"), withPoints ? new AiPointAccountingService(db) : null);
        return path == "claims-new"
            ? (await claims.StartNewCleanAsync(_office.CaseId, _office.UserId.ToString(), default)).Succeeded
            : (await claims.AbandonWorkflowAsync(_office.CaseId, _office.UserId.ToString(), default)).Succeeded;
    }

    [Theory]
    [InlineData("defense", AiStepType.GenerateDefenses, AiJobStatus.Queued)]
    [InlineData("defense", AiStepType.DefenseMemoDraft, AiJobStatus.Processing)]
    [InlineData("claims-new", AiStepType.LawsuitFacts, AiJobStatus.Queued)]
    [InlineData("claims-abandon", AiStepType.LawsuitFacts, AiJobStatus.Processing)]
    public async Task Starting_over_returns_the_held_point_and_deletes_the_job(string path, AiStepType step, AiJobStatus status)
    {
        var job = await _office.SubmitHeldJobAsync(step);
        if (status == AiJobStatus.Processing) await LoseWorkerAsync(job.Id, DateTime.UtcNow);

        (await StartOverAsync(path, _office.Open())).Should().BeTrue();

        (await _office.Open().AiJobs.CountAsync()).Should().Be(0);
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    [Theory]
    [InlineData("defense", AiStepType.GenerateDefenses)]
    [InlineData("claims-new", AiStepType.LawsuitFacts)]
    public async Task Starting_over_deletes_nothing_when_the_hold_cannot_be_released(string path, AiStepType step)
    {
        await _office.SubmitHeldJobAsync(step);

        (await StartOverAsync(path, _office.Open(), withPoints: false)).Should().BeFalse();

        var db = _office.Open();
        (await db.AiJobs.CountAsync()).Should().Be(1);
        (await db.WorkflowSnapshots.CountAsync()).Should().Be(0);
        await _office.ShouldHaveUsedAsync(1, charges: 0);
    }

    [Fact]
    public async Task Starting_over_keeps_paid_charges()
    {
        WhenAnalysed();
        var job = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);

        (await StartOverAsync("defense", _office.Open())).Should().BeTrue();

        await _office.ShouldHaveUsedAsync(1, charges: 1);
    }

    [Fact]
    public async Task A_worker_still_running_after_start_over_cannot_charge()
    {
        var job = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        WhenAnalysed(async () => (await StartOverAsync("defense", _office.Open())).Should().BeTrue());

        await Worker(_office.Open()).ProcessAsync(job.Id, "{}", default);

        (await _office.Open().AiJobs.CountAsync()).Should().Be(0);
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    // ── One definition of used points ───────────────────────────────────────

    [Fact]
    public async Task Held_points_count_as_used_everywhere()
    {
        for (var i = 0; i < 9; i++) await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        var db = _office.Open();
        var admin = new AdminLawyerService(AiTestOffice.Unit(db), NullLogger<AdminLawyerService>.Instance,
            Mock.Of<Application.Common.Interface.IAuditService>(), Mock.Of<global::Lawyer.Application.Common.IUserContextProvider>(), MockUserManager.Create().Object);
        var plans = new SubscriptionService(AiTestOffice.Unit(_office.Open()), NullLogger<SubscriptionService>.Instance, Mock.Of<IEmailService>());

        (await admin.AdjustAiPointsAsync(_office.UserId, -2, default)).Succeeded.Should().BeFalse("only one point is free");
        (await plans.CheckAiRequestAvailability(_office.LawyerId)).Should().BeTrue();

        var adjusted = await admin.AdjustAiPointsAsync(_office.UserId, -1, default);
        adjusted.Data!.Used.Should().Be(9);
        adjusted.Data.Remaining.Should().Be(0);
        adjusted.Data.Limit.Should().Be(9);
        (await plans.CheckAiRequestAvailability(_office.LawyerId)).Should().BeFalse();
        await _office.ShouldHaveUsedAsync(9, charges: 0);
        (await new AiPointAccountingService(_office.Open()).GetCurrentBalanceAsync(_office.LawyerId, default)).Data!.Available.Should().Be(0);
    }

    [Fact]
    public async Task Admin_adjustment_repairs_a_wrong_stored_total_and_ignores_refunded_holds()
    {
        WhenAnalysed(succeeds: false);
        var failed = await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        await Assert.ThrowsAsync<Exception>(() => Worker(_office.Open()).ProcessAsync(failed.Id, "{}", default));
        await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);
        var db = _office.Open();
        (await db.LawyerSubscriptions.SingleAsync()).UsedAiRequests = 7;
        await db.SaveChangesAsync();
        var admin = new AdminLawyerService(AiTestOffice.Unit(db), NullLogger<AdminLawyerService>.Instance,
            Mock.Of<Application.Common.Interface.IAuditService>(), Mock.Of<global::Lawyer.Application.Common.IUserContextProvider>(), MockUserManager.Create().Object);

        (await admin.AdjustAiPointsAsync(_office.UserId, 5, default)).Data!.Remaining.Should().Be(14);

        await _office.ShouldHaveUsedAsync(1, charges: 0);
    }
}
