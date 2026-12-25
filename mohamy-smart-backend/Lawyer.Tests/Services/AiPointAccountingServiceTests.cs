using FluentAssertions;
using Lawyer.Application.Services;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Lawyer.Tests.Services;

public class AiPointAccountingServiceTests : IDisposable
{
    private readonly AppDbContext _dbContext;
    private readonly AiPointAccountingService _sut;

    public AiPointAccountingServiceTests()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"AiPointAccountingServiceTests-{Guid.NewGuid()}")
            .Options;

        _dbContext = new AppDbContext(options);
        _sut = new AiPointAccountingService(_dbContext);
    }

    [Fact]
    public async Task GetCurrentBalanceAsync_ShouldSyncUsedRequestsFromTransactions()
    {
        // Arrange
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 1,
            Name = "تجريبية",
            AiRequestsLimit = 111,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = 1,
            Subscription = subscription,
            UsedAiRequests = 82, // 29 / 111 available
            StartDate = DateTime.UtcNow.AddDays(-5),
            EndDate = DateTime.UtcNow.AddDays(25),
            IsActive = true
        };

        // Seed transactions summing up to 15 points
        var tx1 = new AiPointTransaction
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            LawyerSubscriptionId = lawyerSubscription.Id,
            TransactionType = AiPointTransactionType.Charge,
            Points = 20
        };
        var tx2 = new AiPointTransaction
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            LawyerSubscriptionId = lawyerSubscription.Id,
            TransactionType = AiPointTransactionType.Restore,
            Points = 5
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        _dbContext.AiPointTransactions.AddRange(tx1, tx2);
        await _dbContext.SaveChangesAsync();

        // Act
        var result = await _sut.GetCurrentBalanceAsync(lawyerId, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.Available.Should().Be(96); // 111 - 15 = 96
        result.Data.Used.Should().Be(15);

        // Verify database updated
        var dbSub = await _dbContext.LawyerSubscriptions.FirstAsync(s => s.LawyerId == lawyerId);
        dbSub.UsedAiRequests.Should().Be(15);
    }

    [Fact]
    public async Task ChargeSuccessfulDirectActionAsync_ShouldFail_IfLimitExceeded()
    {
        // Arrange
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 1,
            Name = "تجريبية",
            AiRequestsLimit = 111,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = 1,
            Subscription = subscription,
            UsedAiRequests = 110, // only 1 left
            StartDate = DateTime.UtcNow.AddDays(-5),
            EndDate = DateTime.UtcNow.AddDays(25),
            IsActive = true
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        await _dbContext.SaveChangesAsync();

        // Act - charge 5 points (would exceed 111)
        var result = await _sut.ChargeSuccessfulDirectActionAsync(
            lawyerId,
            AiStepType.FactAnalysis,
            5,
            Guid.NewGuid(),
            "SmartAnalysis",
            Guid.NewGuid().ToString(),
            "خصم تجريبي",
            CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.PaymentRequired);
    }

    [Fact]
    public async Task RecordNoChargeDirectActionAsync_ShouldWriteNoChargeTransactionWithoutChangingUsedPoints()
    {
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 101,
            Name = "تجريبية",
            AiRequestsLimit = 111,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = subscription.Id,
            Subscription = subscription,
            UsedAiRequests = 7,
            StartDate = DateTime.UtcNow.AddDays(-5),
            EndDate = DateTime.UtcNow.AddDays(25),
            IsActive = true
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        await _dbContext.SaveChangesAsync();

        var result = await _sut.RecordNoChargeDirectActionAsync(
            lawyerId,
            AiStepType.Chat,
            null,
            "SmartChat",
            Guid.NewGuid().ToString(),
            "رسالة مجانية",
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        var dbSub = await _dbContext.LawyerSubscriptions.FirstAsync(s => s.LawyerId == lawyerId);
        dbSub.UsedAiRequests.Should().Be(7);

        var transaction = await _dbContext.AiPointTransactions.SingleAsync(t => t.LawyerId == lawyerId);
        transaction.StepType.Should().Be(AiStepType.Chat);
        transaction.TransactionType.Should().Be(AiPointTransactionType.NoCharge);
        transaction.Points.Should().Be(0);
        transaction.BalanceBefore.Should().Be(7);
        transaction.BalanceAfter.Should().Be(7);
    }

    [Fact]
    public async Task ChargeSuccessfulJobAsync_ShouldFail_IfLimitExceeded()
    {
        // Arrange
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 1,
            Name = "تجريبية",
            AiRequestsLimit = 111,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = 1,
            Subscription = subscription,
            UsedAiRequests = 110, // only 1 left
            StartDate = DateTime.UtcNow.AddDays(-5),
            EndDate = DateTime.UtcNow.AddDays(25),
            IsActive = true
        };

        var job = new AiJob
        {
            Id = Guid.NewGuid(),
            CaseId = Guid.NewGuid(),
            RunId = Guid.NewGuid().ToString(),
            WorkflowType = "SmartAnalysis",
            StepType = AiStepType.FactAnalysis,
            PointCost = 5,
            ChargeState = AiChargeState.Pending
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        _dbContext.AiJobs.Add(job);
        await _dbContext.SaveChangesAsync();

        // Act - charge 5 points for the job
        var result = await _sut.ChargeSuccessfulJobAsync(job, lawyerId, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.PaymentRequired);
    }

    [Fact]
    public async Task ReserveJobStartAsync_ShouldHoldPointBeforeAiExecution()
    {
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 201,
            Name = "تجريبية",
            AiRequestsLimit = 10,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = subscription.Id,
            Subscription = subscription,
            UsedAiRequests = 9,
            StartDate = DateTime.UtcNow.AddDays(-1),
            EndDate = DateTime.UtcNow.AddDays(10),
            IsActive = true
        };
        var job = new AiJob
        {
            Id = Guid.NewGuid(),
            CaseId = Guid.NewGuid(),
            StepType = AiStepType.AnalysisDefense,
            PointCost = 1,
            ChargeState = AiChargeState.Pending
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        _dbContext.AiJobs.Add(job);
        await _dbContext.SaveChangesAsync();

        var result = await _sut.ReserveJobStartAsync(job, lawyerId, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        job.ChargeState.Should().Be(AiChargeState.Held);

        var dbSub = await _dbContext.LawyerSubscriptions.SingleAsync(s => s.Id == lawyerSubscription.Id);
        dbSub.UsedAiRequests.Should().Be(10);

        var hold = await _dbContext.AiPointTransactions.SingleAsync(t => t.AiJobId == job.Id);
        hold.TransactionType.Should().Be(AiPointTransactionType.Hold);
        hold.Points.Should().Be(1);
        hold.BalanceBefore.Should().Be(9);
        hold.BalanceAfter.Should().Be(10);
    }

    [Fact]
    public async Task ReserveJobStartAsync_ShouldRejectWhenHeldPointsExhaustBalance()
    {
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 202,
            Name = "تجريبية",
            AiRequestsLimit = 10,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = subscription.Id,
            Subscription = subscription,
            UsedAiRequests = 10,
            StartDate = DateTime.UtcNow.AddDays(-1),
            EndDate = DateTime.UtcNow.AddDays(10),
            IsActive = true
        };
        var job = new AiJob
        {
            Id = Guid.NewGuid(),
            CaseId = Guid.NewGuid(),
            StepType = AiStepType.AnalysisDefense,
            PointCost = 1,
            ChargeState = AiChargeState.Pending
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        _dbContext.AiJobs.Add(job);
        await _dbContext.SaveChangesAsync();

        var result = await _sut.ReserveJobStartAsync(job, lawyerId, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.PaymentRequired);
        job.ChargeState.Should().Be(AiChargeState.Pending);
        (await _dbContext.AiPointTransactions.CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task ChargeSuccessfulJobAsync_ShouldConvertHeldPointToChargeWithoutDoubleCounting()
    {
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 203,
            Name = "تجريبية",
            AiRequestsLimit = 10,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = subscription.Id,
            Subscription = subscription,
            UsedAiRequests = 0,
            StartDate = DateTime.UtcNow.AddDays(-1),
            EndDate = DateTime.UtcNow.AddDays(10),
            IsActive = true
        };
        var job = new AiJob
        {
            Id = Guid.NewGuid(),
            CaseId = Guid.NewGuid(),
            StepType = AiStepType.AnalysisDefense,
            PointCost = 1,
            ChargeState = AiChargeState.Pending
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        _dbContext.AiJobs.Add(job);
        await _dbContext.SaveChangesAsync();
        await _sut.ReserveJobStartAsync(job, lawyerId, CancellationToken.None);

        var result = await _sut.ChargeSuccessfulJobAsync(job, lawyerId, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        job.ChargeState.Should().Be(AiChargeState.Charged);
        job.ChargedPoints.Should().Be(1);

        var dbSub = await _dbContext.LawyerSubscriptions.SingleAsync(s => s.Id == lawyerSubscription.Id);
        dbSub.UsedAiRequests.Should().Be(1);

        var transaction = await _dbContext.AiPointTransactions.SingleAsync(t => t.AiJobId == job.Id);
        transaction.TransactionType.Should().Be(AiPointTransactionType.Charge);
        transaction.Points.Should().Be(1);
    }

    [Theory]
    [InlineData(true, 1, 9)]
    [InlineData(false, 0, 10)]
    public async Task HeldPoint_IsSeparateFromUsageUntilJobFinishes(bool succeeds, int used, int available)
    {
        var (plan, job) = await StartHeldRunAsync();
        var during = (await _sut.GetCurrentBalanceAsync(plan.LawyerId, default)).Data!;
        (during.Used, during.Held, during.Available).Should().Be((0, 1, 9));

        var completed = succeeds
            ? await _sut.ChargeSuccessfulJobAsync(job, plan.LawyerId, default)
            : await _sut.MarkNoChargeAsync(job, plan.LawyerId, AiPointReasonCode.Failed, "failed", default);
        var balance = completed.Data!.Balance!;
        (balance.Used, balance.Held, balance.Available).Should().Be((used, 0, available));
        (await _sut.GetCurrentBalanceAsync(plan.LawyerId, default)).Data.Should().Be(balance);
    }

    [Fact]
    public async Task UnrelatedRefund_DoesNotHideAnotherJobsHold()
    {
        var (plan, _) = await StartHeldRunAsync();
        foreach (var type in new[] { AiPointTransactionType.Charge, AiPointTransactionType.Restore })
            _dbContext.Add(new AiPointTransaction
            {
                LawyerSubscriptionId = plan.Id, LawyerId = plan.LawyerId, TransactionType = type, Points = 2
            });
        await _dbContext.SaveChangesAsync();
        var balance = (await _sut.GetCurrentBalanceAsync(plan.LawyerId, default)).Data!;
        (balance.Used, balance.Held, balance.Available).Should().Be((0, 1, 9));
    }

    [Fact]
    public async Task PointHistory_PageTwoIncludesOnlyRemainingTransactionsForThisLawyer()
    {
        var owner = Guid.NewGuid();
        var time = DateTime.UtcNow;
        _dbContext.AddRange(Enumerable.Range(0, 102).Select(i => new AiPointTransaction
        {
            Id = Guid.NewGuid(), LawyerId = i == 0 ? Guid.NewGuid() : owner, CreatedAt = time,
            TransactionType = AiPointTransactionType.Charge, Points = 1
        }));
        await _dbContext.SaveChangesAsync();
        var first = await _sut.GetHistoryAsync(owner, null, null, null, null, null, default);
        var second = await _sut.GetHistoryAsync(owner, null, null, null, null, null, default, 2);
        first.Meta!["hasNextPage"].Should().Be(true);
        second.Meta!["hasNextPage"].Should().Be(false);
        second.Data.Should().ContainSingle();
        first.Data!.Concat(second.Data!).Select(t => t.Id).Distinct().Should().HaveCount(101);
    }

    private async Task<(LawyerSubscription Subscription, AiJob Job)> StartHeldRunAsync()
    {
        var subscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(), LawyerId = Guid.NewGuid(),
            Subscription = new Subscription { Id = 204, Name = "شهري", AiRequestsLimit = 10, DurationDays = 30 },
            StartDate = DateTime.UtcNow.AddDays(-1), EndDate = DateTime.UtcNow.AddDays(10)
        };
        var job = new AiJob
        {
            Id = Guid.NewGuid(), CaseId = Guid.NewGuid(), RunId = "test-run",
            StepType = AiStepType.AnalysisDefense, ChargeState = AiChargeState.Pending
        };
        _dbContext.AddRange(subscription, job);
        await _dbContext.SaveChangesAsync();
        (await _sut.ReserveJobStartAsync(job, subscription.LawyerId, default)).Succeeded.Should().BeTrue();
        return (subscription, job);
    }

    [Fact]
    public async Task ReanalyzingTheSameDefense_CostsOneMorePointOnlyOnSuccess()
    {
        var (plan, original) = await StartHeldRunAsync();
        await _sut.ChargeSuccessfulJobAsync(original, plan.LawyerId, default);
        var repeat = new AiJob
        {
            CaseId = original.CaseId,
            RunId = original.RunId,
            StepType = original.StepType,
            IsRepeatAttempt = true,
            RepeatIntent = AiRepeatIntent.RegenerateAfterSuccess,
            ConfirmationAcceptedAt = DateTime.UtcNow,
            ChargeState = AiChargeState.Pending
        };
        _dbContext.Add(repeat);
        var reservation = await _sut.ReserveJobStartAsync(repeat, plan.LawyerId, default);
        var pending = reservation.Data!.Balance!;
        (pending.Used, pending.Held, pending.Available).Should().Be((1, 1, 8));

        await _sut.ChargeSuccessfulJobAsync(repeat, plan.LawyerId, default);
        await _sut.ChargeSuccessfulJobAsync(repeat, plan.LawyerId, default);
        var final = (await _sut.GetCurrentBalanceAsync(plan.LawyerId, default)).Data!;
        (final.Used, final.Held, final.Available).Should().Be((2, 0, 8));
    }

    [Fact]
    public async Task FiveDefenseMemoCostsTenPointsIncludingReviewAndFinalDraft()
    {
        var (subscription, firstDefense) = await StartHeldRunAsync();
        var owner = subscription.LawyerId;
        await _sut.ChargeSuccessfulJobAsync(firstDefense, owner, default);
        var steps = new[] { AiStepType.FactAnalysis, AiStepType.GenerateDefenses,
            AiStepType.AnalysisDefense, AiStepType.AnalysisDefense, AiStepType.AnalysisDefense, AiStepType.AnalysisDefense,
            AiStepType.FinalRequirements, AiStepType.DefenseMemoDraft };
        foreach (var step in steps)
        {
            var job = new AiJob { CaseId = firstDefense.CaseId, RunId = firstDefense.RunId, StepType = step };
            _dbContext.Add(job);
            (await _sut.ReserveJobStartAsync(job, owner, default)).Succeeded.Should().BeTrue();
            await _sut.ChargeSuccessfulJobAsync(job, owner, default);
            await _sut.ChargeSuccessfulJobAsync(job, owner, default);
        }
        await _sut.ChargeSuccessfulDirectActionAsync(owner, AiStepType.ClarifyFacts, 1, firstDefense.CaseId,
            "clarify-facts", null, "Review", default);
        var balance = (await _sut.GetCurrentBalanceAsync(owner, default)).Data!;
        (balance.Used, balance.Held, balance.Available).Should().Be((10, 0, 0));
        (await _dbContext.AiPointTransactions.CountAsync(t => t.StepType == AiStepType.AnalysisDefense &&
            t.TransactionType == AiPointTransactionType.Charge)).Should().Be(5);
    }

    [Fact]
    public async Task FailedJobAfterRenewal_RestoresOnlyTheOriginalSubscription()
    {
        var (original, job) = await StartHeldRunAsync();
        original.IsActive = false;
        var renewed = new LawyerSubscription
        {
            Id = Guid.NewGuid(), LawyerId = original.LawyerId, Subscription = original.Subscription,
            StartDate = DateTime.UtcNow, EndDate = DateTime.UtcNow.AddDays(30), UsedAiRequests = 2
        };
        _dbContext.Add(renewed);
        await _dbContext.SaveChangesAsync();
        await _sut.MarkNoChargeAsync(job, original.LawyerId, AiPointReasonCode.Failed, "failed", default);
        original.UsedAiRequests.Should().Be(0);
        renewed.UsedAiRequests.Should().Be(2);
        var reversal = await _dbContext.AiPointTransactions.SingleAsync(t => t.TransactionType == AiPointTransactionType.Restore);
        reversal.LawyerSubscriptionId.Should().Be(original.Id);
    }

    [Fact]
    public async Task SuccessfulRetryAfterRestoredHold_ChargesOnce()
    {
        var (subscription, job) = await StartHeldRunAsync();
        var lawyer = subscription.LawyerId;
        await _sut.MarkNoChargeAsync(job, lawyer, AiPointReasonCode.Failed, "failed", default);
        var retry = new AiJob
        {
            Id = Guid.NewGuid(), CaseId = job.CaseId, StepType = job.StepType,
            RunId = job.RunId, ChargeState = AiChargeState.Pending
        };
        _dbContext.Add(retry);
        await _dbContext.SaveChangesAsync();
        (await _sut.ReserveJobStartAsync(retry, lawyer, default)).Succeeded.Should().BeTrue();
        (await _sut.ChargeSuccessfulJobAsync(retry, lawyer, default)).Succeeded.Should().BeTrue();
        await _sut.ChargeSuccessfulJobAsync(retry, lawyer, default);
        (await _sut.GetCurrentBalanceAsync(lawyer, default)).Data!.Used.Should().Be(1);
    }

    [Fact]
    public async Task MarkNoChargeAsync_ShouldRestoreHeldPointOnFailure()
    {
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 204,
            Name = "تجريبية",
            AiRequestsLimit = 10,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = subscription.Id,
            Subscription = subscription,
            UsedAiRequests = 4,
            StartDate = DateTime.UtcNow.AddDays(-1),
            EndDate = DateTime.UtcNow.AddDays(10),
            IsActive = true
        };
        var job = new AiJob
        {
            Id = Guid.NewGuid(),
            CaseId = Guid.NewGuid(),
            StepType = AiStepType.AnalysisDefense,
            PointCost = 1,
            ChargeState = AiChargeState.Pending
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        _dbContext.AiJobs.Add(job);
        await _dbContext.SaveChangesAsync();
        await _sut.ReserveJobStartAsync(job, lawyerId, CancellationToken.None);

        var result = await _sut.MarkNoChargeAsync(
            job,
            lawyerId,
            AiPointReasonCode.Failed,
            "لم يتم خصم أي نقاط لأن الطلب لم يكتمل بنجاح.",
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        job.ChargeState.Should().Be(AiChargeState.Restored);

        var dbSub = await _dbContext.LawyerSubscriptions.SingleAsync(s => s.Id == lawyerSubscription.Id);
        dbSub.UsedAiRequests.Should().Be(4);

        var transactions = await _dbContext.AiPointTransactions
            .Where(t => t.AiJobId == job.Id)
            .ToListAsync();
        transactions.Select(t => t.TransactionType).Should().BeEquivalentTo(
            new[] { AiPointTransactionType.Hold, AiPointTransactionType.Restore });
        var restore = transactions.Single(t => t.TransactionType == AiPointTransactionType.Restore);
        restore.BalanceBefore.Should().Be(5);
        restore.BalanceAfter.Should().Be(4);
    }

    [Fact]
    public async Task ValidateCanStartAsync_DoesNotWaiveCostWhenAnotherStepWasCharged()
    {
        // Arrange
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 1,
            Name = "تجريبية",
            AiRequestsLimit = 1,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = 1,
            Subscription = subscription,
            UsedAiRequests = 1, // 0 points remaining!
            StartDate = DateTime.UtcNow.AddDays(-5),
            EndDate = DateTime.UtcNow.AddDays(25),
            IsActive = true
        };

        var runId = "test-run-123";

        // Add a previous charge transaction for this RunId
        var chargeTx = new AiPointTransaction
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            LawyerSubscriptionId = lawyerSubscription.Id,
            WorkflowRunId = runId,
            TransactionType = AiPointTransactionType.Charge,
            Points = 1,
            ReasonCode = AiPointReasonCode.Success,
            MessageAr = "Already charged"
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        _dbContext.AiPointTransactions.Add(chargeTx);
        await _dbContext.SaveChangesAsync();

        // Act - Validate for a step that normally costs 1 point, but with runId
        var result = await _sut.ValidateCanStartAsync(lawyerId, AiStepType.FactAnalysis, runId, "SmartAnalysis", CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.PaymentRequired);
    }

    [Fact]
    public async Task ChargeSuccessfulJobAsync_ChargesEachStepInOneRunOnlyOnce()
    {
        // Arrange
        var lawyerId = Guid.NewGuid();
        var subscription = new Subscription
        {
            Id = 1,
            Name = "تجريبية",
            AiRequestsLimit = 111,
            DurationDays = 30
        };
        var lawyerSubscription = new LawyerSubscription
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            SubscriptionId = 1,
            Subscription = subscription,
            UsedAiRequests = 10, // 101 left
            StartDate = DateTime.UtcNow.AddDays(-5),
            EndDate = DateTime.UtcNow.AddDays(25),
            IsActive = true
        };

        var runId = "test-run-456";

        // Add a previous charge transaction for this RunId
        var chargeTx = new AiPointTransaction
        {
            Id = Guid.NewGuid(),
            LawyerId = lawyerId,
            LawyerSubscriptionId = lawyerSubscription.Id,
            WorkflowRunId = runId,
            TransactionType = AiPointTransactionType.Charge,
            Points = 1,
            ReasonCode = AiPointReasonCode.Success,
            MessageAr = "First step charge"
        };

        var job = new AiJob
        {
            Id = Guid.NewGuid(),
            CaseId = Guid.NewGuid(),
            RunId = runId,
            WorkflowType = "SmartAnalysis",
            StepType = AiStepType.ClarifyFacts,
            PointCost = 1,
            ChargeState = AiChargeState.Pending
        };

        _dbContext.Subscriptions.Add(subscription);
        _dbContext.LawyerSubscriptions.Add(lawyerSubscription);
        _dbContext.AiPointTransactions.Add(chargeTx);
        _dbContext.AiJobs.Add(job);
        await _dbContext.SaveChangesAsync();

        // Act - Charge
        var result = await _sut.ChargeSuccessfulJobAsync(job, lawyerId, CancellationToken.None);

        // Assert
        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.ChargedPoints.Should().Be(1);
        result.Data.ChargeState.Should().Be(AiChargeState.Charged);
        await _sut.ChargeSuccessfulJobAsync(job, lawyerId, default);
        (await _dbContext.AiPointTransactions.CountAsync(t => t.AiJobId == job.Id &&
            t.TransactionType == AiPointTransactionType.Charge)).Should().Be(1);
    }

    public void Dispose()
    {
        _dbContext.Database.EnsureDeleted();
        _dbContext.Dispose();
    }
}
