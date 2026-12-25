using Lawyer.Core.Dtos.Analytics;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Infrastructure.Repositories;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Tests.Services;

public sealed class AnalyticsOverviewTests : IDisposable
{
    private readonly AppDbContext db = new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
    private readonly DateTime now = DateTime.UtcNow;
    private readonly Core.Models.Lawyer lawyer = new()
    {
        Id = Guid.NewGuid(), ApplicationUser = new ApplicationUser { Id = Guid.NewGuid(), FullName = "نور" }
    };
    private readonly Subscription plan = new() { Name = "أساسية", Price = 300, YearlyPrice = 3000, DurationDays = 30 };

    private LawyerSubscription Subscribe(Subscription subscription, int start, int end)
    {
        var sub = new LawyerSubscription { Lawyer = lawyer, Subscription = subscription,
            StartDate = now.AddDays(start), EndDate = now.AddDays(end) };
        db.Add(sub);
        return sub;
    }

    private Payment Pay(PaymentStatus status, DateTime date, decimal amount = 300)
    {
        var payment = new Payment { Lawyer = lawyer, Subscription = plan, Status = status, Created = date, Amount = amount };
        db.Add(payment);
        return payment;
    }

    [Fact]
    public async Task First_draft_counts_generated_contracts_and_case_drafts_once_per_lawyer()
    {
        db.Add(new AiJob { Case = new Case { Lawyer = lawyer }, Status = AiJobStatus.Completed, StepType = AiStepType.DefenseMemoDraft });
        db.AddRange(new LegalContract { LawyerId = lawyer.Id, Status = LegalContractStatus.Generated },
            new LegalContract { LawyerId = Guid.NewGuid(), Status = LegalContractStatus.Generated },
            new LegalContract { LawyerId = Guid.NewGuid(), Status = LegalContractStatus.Failed });
        await db.SaveChangesAsync();
        var sales = await new AnalyticsRepository(db).GetSalesAsync(default);
        sales.FirstDraftToday.Should().Be(2);
    }

    [Fact]
    public async Task Conversion_counts_each_lawyer_once_and_excludes_refunds_and_duplicate_documents()
    {
        lawyer.Created = now.AddDays(-2);
        var file = new Case { Lawyer = lawyer };
        db.AddRange(new CaseSourceDocument { Case = file }, new CaseSourceDocument { Case = file });
        db.Add(new AiJob { Case = file, Status = AiJobStatus.Completed, StepType = AiStepType.DefenseMemoDraft });
        Subscribe(new Subscription { Name = "Free Trial", Price = 0 }, -1, 3);
        Subscribe(new Subscription { Name = "Office", Product = "Office", Price = 100 }, -1, 5);
        Pay(PaymentStatus.Success, now);
        Pay(PaymentStatus.Success, now);
        Pay(PaymentStatus.Refunded, now);
        db.Add(new AiUsageRecord { LawyerId = lawyer.Id, EstimatedCostUsd = 2.25m });
        await db.SaveChangesAsync();
        var sales = await new AnalyticsRepository(db).GetSalesAsync(default);
        sales.Plans.Single().Revenue.Should().Be(600);
        sales.BuyersToday.Should().Be(1);
        sales.Converted.Should().Be(1);
        sales.PaidTrials.Should().Be(1);
        sales.FirstDocumentToday.Should().Be(1);
        sales.FirstDraftToday.Should().Be(1);
        sales.OfficeOnly.Should().Be(0);
        sales.AiCostUsd.Should().Be(2.25m);
    }

    [Fact]
    public async Task TrialThenAnnualSale_IsNewNotRenewed_AndPaymentAloneIsNotUsage()
    {
        Subscribe(new Subscription { Name = "Free Trial" }, -11, -4);
        Subscribe(plan, -4, 361);
        Pay(PaymentStatus.Success, now.AddDays(-4), 3000).BillingCycle = "yearly";
        await db.SaveChangesAsync();
        var repo = new AnalyticsRepository(db);
        var result = await repo.GetSubscriptionMetricsAsync();
        result.TotalNewSubscribers.Should().Be(1);
        result.Renewals.Should().Be(0);
        result.Upgrades.Should().Be(0);
        (await repo.GetFinancialMetricsAsync()).MonthlyRecurringRevenue.Should().Be(250);
        (await repo.GetEngagementMetricsAsync()).DailyActiveUsers.Should().Be(0);
        (await repo.GetEngagementMetricsAsync()).MonthlyActiveUsers.Should().Be(0);
        Pay(PaymentStatus.Success, now.AddDays(-2));
        Pay(PaymentStatus.Refunded, now.AddDays(-50));
        await db.SaveChangesAsync();
        result = await repo.GetSubscriptionMetricsAsync();
        result.Renewals.Should().Be(1);
        result.Refunds.Should().Be(0);
    }

    [Fact]
    public async Task FollowUp_RejectsStaleChanges_AndNeverAltersPayment()
    {
        var payment = Pay(PaymentStatus.NeedsReview, now.AddHours(-2));
        var admin = new ApplicationUser { Id = Guid.NewGuid(), FullName = "المسؤول" };
        db.Add(admin);
        await db.SaveChangesAsync();
        var repo = new AnalyticsRepository(db);
        var change = new FollowUpChange(payment.Id, "payment", 0, true);
        (await repo.ChangeFollowUpAsync(change, admin.Id, default)).Should().BeTrue();
        (await repo.ChangeFollowUpAsync(change, admin.Id, default)).Should().BeFalse();
        (await repo.ChangeFollowUpAsync(change with { Done = false, Revision = 1 }, admin.Id, default)).Should().BeTrue();
        var overview = await repo.GetOverviewAsync(default);
        var item = overview.FollowUps.Single();
        item.UserId.Should().Be(lawyer.ApplicationUserId);
        item.History.Select(e => e.Done).Should().Equal(false, true);
        item.History.First().Admin.Should().Be(admin.FullName);
        payment.Status.Should().Be(PaymentStatus.NeedsReview);
        payment.Status = PaymentStatus.Success;
        await db.SaveChangesAsync();
        (await repo.ChangeFollowUpAsync(change with { Revision = 2 }, admin.Id, default)).Should().BeFalse();
    }

    [Fact]
    public async Task Overview_UsesCairoDates_ExcludesTodayAndCountsFirstEventsOnce()
    {
        var date = now.Date.AddDays(-8).AddHours(23);
        Pay(PaymentStatus.Success, date);
        Pay(PaymentStatus.Success, date.AddMinutes(5));
        Pay(PaymentStatus.Failed, date);
        Pay(PaymentStatus.NeedsReview, date);
        Pay(PaymentStatus.Success, now);
        db.Add(new Case { Lawyer = lawyer, Created = date });
        db.Add(new Case { Lawyer = lawyer, Created = date.AddDays(1) });
        await db.SaveChangesAsync();
        var report = await new AnalyticsRepository(db).GetOverviewAsync(default);
        report.Days.Should().HaveCount(60);
        var day = report.Days.Single(d => d.Collected > 0);
        day.Day.Should().Be(DateOnly.FromDateTime(date.AddDays(1)));
        day.Collected.Should().Be(600);
        day.ReviewPayments.Should().Be(1);
        day.FirstPayments.Should().Be(1);
        report.Days.Sum(d => d.FirstCases).Should().Be(1);
    }

    [Fact]
    public async Task FollowUp_ExcludesActivatedTrialsAndAlreadyRenewedPlans()
    {
        Subscribe(new Subscription { Name = "تجربة" }, -3, 4);
        await db.SaveChangesAsync();
        var repo = new AnalyticsRepository(db);
        (await repo.GetOverviewAsync(default)).FollowUps.Single().Reason.Should().Be("trial");
        db.Add(new Case { Lawyer = lawyer, Created = now });
        await db.SaveChangesAsync();
        (await repo.GetOverviewAsync(default)).FollowUps.Should().BeEmpty();
        Subscribe(plan, -28, 2);
        await db.SaveChangesAsync();
        (await repo.GetOverviewAsync(default)).FollowUps.Single().Reason.Should().Be("expiry");
        Subscribe(plan, 2, 32);
        await db.SaveChangesAsync();
        (await repo.GetOverviewAsync(default)).FollowUps.Should().BeEmpty();
    }

    [Fact]
    public async Task AdminDetails_KeepDisabledAccountsIncludedInTotals()
    {
        lawyer.ApplicationUser.IsActive = false;
        lawyer.IsActive = false;
        Pay(PaymentStatus.Success, now.AddDays(-10));
        await db.SaveChangesAsync();
        var repo = new AnalyticsRepository(db);
        foreach (var metric in new[] { "quiet", "revenue" })
        {
            var page = await repo.GetPeopleAsync(metric, 1, default);
            page.Total.Should().Be(1);
            page.Items.Single().UserId.Should().Be(lawyer.ApplicationUserId);
        }
    }

    [Fact]
    public async Task DetailPages_ReconcileWithSalesAndUsage_UsingAccountIds()
    {
        Subscribe(plan, -14, 16);
        Pay(PaymentStatus.Success, now.AddDays(-10));
        Pay(PaymentStatus.Success, now.AddDays(-5));
        Pay(PaymentStatus.Refunded, now.AddDays(-4), 100);
        db.Add(new Case { Lawyer = lawyer, Created = now.AddHours(-12) });
        db.Add(new AiUsageRecord { LawyerId = lawyer.ApplicationUser.Id, CreatedAt = now.AddHours(-2) });
        await db.SaveChangesAsync();
        var repo = new AnalyticsRepository(db);
        var finance = await repo.GetFinancialMetricsAsync();
        var usage = await repo.GetEngagementMetricsAsync();
        var sales = await repo.GetSubscriptionMetricsAsync();
        var active = await repo.GetPeopleAsync("active", 1, default);
        active.Total.Should().Be(usage.MonthlyActiveUsers).And.Be(1);
        active.Items.Single().Value.Should().Be(2);
        active.Items.Single().UserId.Should().Be(lawyer.ApplicationUserId);
        (await repo.GetPeopleAsync("repeat", 1, default)).Total.Should().Be(sales.Renewals).And.Be(1);
        (await repo.GetPeopleAsync("revenue", 1, default)).Sum.Should().Be(finance.TotalRevenue).And.Be(600);
        (await repo.GetPeopleAsync("refunded", 1, default)).Sum.Should().Be(finance.TotalRefunds).And.Be(100);
        (await repo.GetPeopleAsync("monthly", 1, default)).Sum.Should().Be(finance.MonthlyRecurringRevenue).And.Be(300);
    }

    [Fact]
    public async Task Inactivity_RequiresPastUse_AndEndsAfterNewOfficeWork()
    {
        Subscribe(plan, -30, 30);
        await db.SaveChangesAsync();
        var repo = new AnalyticsRepository(db);
        (await repo.GetOverviewAsync(default)).FollowUps.Should().BeEmpty();
        db.Add(new Case { Lawyer = lawyer, Created = now.AddDays(-18) });
        await db.SaveChangesAsync();
        (await repo.GetOverviewAsync(default)).FollowUps.Single().Reason.Should().Be("quiet");
        db.Add(new OfficeActivity { ActorId = lawyer.ApplicationUserId, OccurredAt = now.AddMinutes(-1), Resource = "موكل" });
        await db.SaveChangesAsync();
        (await repo.GetOverviewAsync(default)).FollowUps.Should().BeEmpty();
    }

    [Fact]
    public async Task Cohorts_ShowFirstMonthConversion_AndOnlyCompletedRetentionMonths()
    {
        var cairo = TimeZoneInfo.ConvertTimeBySystemTimeZoneId(now, "Africa/Cairo");
        lawyer.Created = new DateTime(cairo.Year, cairo.Month, 5, 12, 0, 0, DateTimeKind.Utc).AddMonths(-2);
        db.Add(new Case { Lawyer = lawyer, Created = lawyer.Created.AddDays(5) });
        Pay(PaymentStatus.Success, lawyer.Created.AddDays(10));
        db.Add(new AiUsageRecord { LawyerId = lawyer.Id, CreatedAt = lawyer.Created.AddMonths(1) });
        await db.SaveChangesAsync();
        var group = (await new AnalyticsRepository(db).GetCohortAnalysisAsync()).Single();
        group.FirstCases.Should().Be(1);
        group.FirstPayments.Should().Be(1);
        group.RetentionRates.Should().ContainSingle().Which.Value.Should().Be(100);
    }

    public void Dispose() => db.Dispose();
}
