using Hangfire;
using Hangfire.Common;
using Hangfire.States;
using Lawyer.Application.Dtos;
using Lawyer.Application.IServices;
using Lawyer.Application.Services;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Lawyer.Core.Setting;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Infrastructure.Persistence.Repositories;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Lawyer.Tests.Services;

public class PaymentServiceTests : IDisposable
{
    private readonly AppDbContext _dbContext;
    private readonly Mock<ISubscriptionService> _subscriptionServiceMock;
    private readonly Mock<IHttpClientFactory> _httpClientFactoryMock;
    private readonly Mock<ILogger<PaymobService>> _loggerMock;
    private readonly IOptions<PaymobSettings> _settings;

    public PaymentServiceTests()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"PaymentServiceTests-{Guid.NewGuid()}")
            .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning))
            .Options;

        _dbContext = new AppDbContext(options);
        _subscriptionServiceMock = new Mock<ISubscriptionService>();
        _httpClientFactoryMock = new Mock<IHttpClientFactory>();
        _loggerMock = new Mock<ILogger<PaymobService>>();

        _settings = Options.Create(new PaymobSettings
        {
            SecretKey = "test-key",
            PublicKey = "test-public",
            HMAC = "test-hmac",
            CardIntegrationId = "1",
            MobileIntegrationId = "2",
            CallbackBaseUrl = "https://localhost"
        });
    }

    private PaymobService CreateSut()
    {
        var userManager = CreateUserManager();
        var unitOfWork = new UnitOfWork(_dbContext, userManager);
        return new PaymobService(
            unitOfWork,
            _subscriptionServiceMock.Object,
            _httpClientFactoryMock.Object,
            _settings,
            _loggerMock.Object);
    }

    private static UserManager<ApplicationUser> CreateUserManager()
    {
        var store = new Mock<IUserStore<ApplicationUser>>();
        return new Mock<UserManager<ApplicationUser>>(
            store.Object, null!, null!, null!, null!, null!, null!, null!, null!).Object;
    }

    private SubscriptionService Plans() => new(new UnitOfWork(_dbContext, CreateUserManager()),
        NullLogger<SubscriptionService>.Instance, Mock.Of<IEmailService>());

    [Fact]
    public async Task Public_office_prices_follow_the_paid_office_switch_without_hiding_admin_plans()
    {
        _dbContext.Add(new Subscription { Name = "Office", Product = "Office", Price = 125, DurationDays = 30, ShowOnLanding = true });
        await _dbContext.SaveChangesAsync();
        var service = Plans();
        (await service.GetLandingPlansAsync(default)).Data!.Should().BeEmpty();
        (await service.GetAllPlansAsync(true, default)).Data!.Should().ContainSingle();
        _dbContext.Add(new OfficePolicy { RequireSubscription = true });
        await _dbContext.SaveChangesAsync();
        (await service.GetLandingPlansAsync(default)).Data!.Single().Price.Should().Be(125);
    }

    [Fact]
    public async Task Price_schedule_changes_quotes_at_Cairo_midnight_and_blocks_a_stale_checkout()
    {
        var lawyer = new Core.Models.Lawyer { ApplicationUser = new ApplicationUser { FullName = "Test" } };
        var plan = new Subscription { Name = "Plan", Price = 125, YearlyPrice = 1200, DurationDays = 30, ShowOnLanding = true };
        _dbContext.AddRange(lawyer, plan);
        await _dbContext.SaveChangesAsync();
        var service = Plans();
        var day = Subscription.BillingDay(DateTime.UtcNow);
        var request = new UpdateSubscriptionDto { ChangeSchedule = true, PriceChangeDay = day, NextPrice = 180 };
        (await service.EditPlanAsync(plan.Id, request, default)).Succeeded.Should().BeFalse();
        request.PriceChangeDay = day.AddDays(1);
        (await service.EditPlanAsync(plan.Id, request, default)).Succeeded.Should().BeTrue();
        plan.PriceAt(false, day).Should().Be(125);
        plan.PriceAt(false, day.AddDays(1)).Should().Be(180);
        plan.PriceAt(true, day.AddDays(1)).Should().Be(1200);
        plan.PriceChangeDay = day;
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();
        (await service.GetLandingPlansAsync(default)).Data!.Single().Price.Should().Be(180);
        (await service.GetAllPlansAsync(true, default)).Data!.Single().Price.Should().Be(180);
        var result = await CreateSut().InitiatePaymentAsync(lawyer.Id,plan.Id,"card","monthly",default,125,30);
        result.Succeeded.Should().BeFalse();
        _dbContext.Payments.Should().BeEmpty();
        Subscription.BillingDay(new DateTime(2026,1,31,22,0,0,DateTimeKind.Utc)).Should().Be(new DateOnly(2026,2,1));
    }

    [Fact]
    public async Task Revenue_aggregates_large_batches_at_the_Cairo_month_boundary()
    {
        var midnight = new DateTime(2026, 1, 31, 22, 0, 0, DateTimeKind.Utc);
        _dbContext.AddRange(Enumerable.Range(0, 5000).Select(i => new Payment {
            Created = midnight.AddSeconds(i - 1600), Amount = 1.25m, Status = PaymentStatus.Success
        }));
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();
        var reports = new AdminReportService(new UnitOfWork(_dbContext, CreateUserManager()), NullLogger<AdminReportService>.Instance);
        var revenue = (await reports.GetRevenueReportAsync(ReportPeriod.Monthly, default)).Data!;
        revenue.DataPoints.Select(p => p.Label).Should().Equal("2026-01", "2026-02");
        revenue.DataPoints.Select(p => p.Amount).Should().Equal(2000m, 4250m);
        revenue.TotalRevenue.Should().Be(6250m);
    }

    [Fact]
    public async Task Omitting_yearly_price_preserves_it_but_explicit_null_disables_sales()
    {
        var plan = new Subscription { Name = "Office", DurationDays = 7, Price = 125, YearlyPrice = 1500 };
        _dbContext.Add(plan);
        await _dbContext.SaveChangesAsync();
        var service = Plans();
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var omit = JsonSerializer.Deserialize<UpdateSubscriptionDto>("{}", options)!;
        (await service.EditPlanAsync(plan.Id, omit, default)).Data!.HasYearlyOption.Should().BeTrue();
        var clear = JsonSerializer.Deserialize<UpdateSubscriptionDto>("{\"yearlyPrice\":null}", options)!;
        (await service.EditPlanAsync(plan.Id, clear, default)).Data!.HasYearlyOption.Should().BeFalse();
        _dbContext.ChangeTracker.Clear();
        (await _dbContext.Set<Subscription>().SingleAsync()).YearlyPrice.Should().BeNull();
    }

    [Theory]
    [InlineData("monthly", 0, 365)]
    [InlineData("yearly", 7, 0)]
    public async Task Invalid_duration_cannot_be_created_edited_activated_or_paid(string cycle, int days, int annualDays)
    {
        var lawyer = new Core.Models.Lawyer { ApplicationUser = new ApplicationUser { FullName = "Test" } };
        var plan = new Subscription { Name = "Office", Price = 125, DurationDays = days, YearlyDurationDays = annualDays, YearlyPrice = 1500 };
        _dbContext.AddRange(lawyer, plan);
        await _dbContext.SaveChangesAsync();
        var service = Plans();
        (await service.CreatePlanAsync(new() { Name = "Bad", Price = 125, DurationDays = days, YearlyDurationDays = annualDays }, default)).Succeeded.Should().BeFalse();
        (await service.EditPlanAsync(plan.Id, new() { DurationDays = days, YearlyDurationDays = annualDays }, default)).Succeeded.Should().BeFalse();
        (await service.ActivateSubscriptionAsync(lawyer.Id, plan.Id, cycle, default)).Succeeded.Should().BeFalse();
        var payment = await CreateSut().InitiatePaymentAsync(lawyer.Id, plan.Id, "card", cycle, default);
        payment.Succeeded.Should().BeFalse();
        _httpClientFactoryMock.VerifyNoOtherCalls();
        _dbContext.Payments.Should().BeEmpty();
    }

    [Fact]
    public async Task Reports_and_record_filter_agree_on_expiry_and_distinguish_account_from_profile()
    {
        var lawyer = new Core.Models.Lawyer { ApplicationUser = new ApplicationUser { FullName = "Test" } };
        var paid = new Subscription { Name = "Weekly", Price = 125, DurationDays = 7 };
        var trial = new Subscription { Name = "Free Trial", Price = 1, DurationDays = 7 };
        var now = DateTime.UtcNow;
        LawyerSubscription Record(Subscription plan, int start) => new() {
            Lawyer = lawyer, Subscription = plan, StartDate = now.AddDays(start),
            EndDate = now.AddDays(start + 7), IsActive = true
        };
        var current = Record(paid,-1);
        var expired = Record(paid,-9);
        _dbContext.AddRange(Record(trial,-18), expired, current);
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();
        var reports = new AdminReportService(new UnitOfWork(_dbContext, CreateUserManager()), NullLogger<AdminReportService>.Instance);
        var totals = (await reports.GetSubscriptionsReportAsync(1, 10, default)).Data!;
        var users = (await reports.GetLawyersReportAsync(default)).Data!;
        users.ActivePaidSubscribers.Should().Be(1);
        users.ExpiredSubscribers.Should().Be(0);
        totals.TotalSubscriptions.Should().Be(3);
        totals.TotalPaid.Should().Be(2);
        totals.TotalTrial.Should().Be(1);
        totals.TotalActive.Should().Be(1);
        totals.ActivePaid.Should().Be(1);
        var service = Plans();
        (await service.GetLawyersPlanAsync(null, true, default)).Data!.Select(x=>x.LawyerSubscriptionId).Should().Equal(current.Id, expired.Id);
        (await service.GetLawyersPlanAsync(false, true, default)).Data!.Should().ContainSingle().Which.LawyerSubscriptionId.Should().Be(expired.Id);
        (await service.GetLawyersPlanAsync(null, null, default, current.Id)).Data!.Should().ContainSingle().Which.IsActive.Should().BeTrue();
        var stats = (await reports.GetLawyersCasesStatsAsync(1, 50, "Test", default)).Data!.Items.Single();
        stats.UserId.Should().Be(lawyer.ApplicationUserId).And.NotBe(stats.LawyerId);
    }

    [Fact]
    public async Task WeeklyRevenue_UsesSuccessfulPaymentsAndSeparatesPriorWeeks()
    {
        var now = DateTime.UtcNow;
        _dbContext.AddRange(
            new Payment { Created = now, Amount = 900, Status = PaymentStatus.Success },
            new Payment { Created = now.AddDays(-10), Amount = 200, Status = PaymentStatus.Success },
            new Payment { Created = now, Amount = 50, Status = PaymentStatus.Failed },
            new Payment { Created = now, Amount = 80, Status = PaymentStatus.Refunded });
        await _dbContext.SaveChangesAsync();
        var reports = new AdminReportService(new UnitOfWork(_dbContext, CreateUserManager()), NullLogger<AdminReportService>.Instance);
        var report = (await reports.GetRevenueReportAsync(ReportPeriod.Weekly, default)).Data!;
        report.CurrentPeriodRevenue.Should().Be(900);
        report.TotalRevenue.Should().Be(1100);
        report.DataPoints.Select(point => point.Amount).Should().Equal(200m, 900m);
    }

    [Fact]
    public async Task GetPaymentHistoryAsync_PageSizeExceeds100_IsCappedTo100()
    {
        var lawyerId = Guid.NewGuid();

        var sub = new Subscription
        {
            Name = "Basic",
            Price = 100,
            DurationDays = 30,
            IsActive = true
        };
        _dbContext.Subscriptions.Add(sub);
        await _dbContext.SaveChangesAsync();

        for (int i = 0; i < 5; i++)
        {
            _dbContext.Payments.Add(new Payment
            {
                LawyerId = lawyerId,
                SubscriptionId = sub.Id,
                Amount = 100,
                Currency = "EGP",
                PaymentMethod = "card",
                TransactionId = $"txn-{i}",
                Status = Lawyer.Core.Enum.PaymentStatus.Success
            });
        }
        await _dbContext.SaveChangesAsync();

        var sut = CreateSut();
        var result = await sut.GetPaymentHistoryAsync(lawyerId, CancellationToken.None, pageNumber: 1, pageSize: 500);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.PageSize.Should().Be(100);
        result.Data.Data.Should().HaveCount(5);
    }

    [Fact]
    public async Task GetPaymentHistoryAsync_PageNumberBeyondData_ReturnsEmptyList()
    {
        var lawyerId = Guid.NewGuid();

        var sub = new Subscription
        {
            Name = "Basic",
            Price = 100,
            DurationDays = 30,
            IsActive = true
        };
        _dbContext.Subscriptions.Add(sub);
        await _dbContext.SaveChangesAsync();

        _dbContext.Payments.Add(new Payment
        {
            LawyerId = lawyerId,
            SubscriptionId = sub.Id,
            Amount = 100,
            Currency = "EGP",
            PaymentMethod = "card",
            TransactionId = "txn-1",
            Status = Lawyer.Core.Enum.PaymentStatus.Success
        });
        await _dbContext.SaveChangesAsync();

        var sut = CreateSut();
        var result = await sut.GetPaymentHistoryAsync(lawyerId, CancellationToken.None, pageNumber: 999, pageSize: 10);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.Data.Should().BeEmpty();
    }

    [Theory]
    [InlineData(false, PaymentStatus.Pending)]
    [InlineData(true, PaymentStatus.Pending)]
    [InlineData(false, PaymentStatus.Expired)]
    [InlineData(true, PaymentStatus.Expired)]
    public async Task VerifiedPayment_ActivatesOnceDespiteDisconnectedCallerAndEmailFailure(bool useBrowserCallback, PaymentStatus initialStatus)
    {
        const string orderId = "test-order";
        var lawyer = new Core.Models.Lawyer
        {
            ApplicationUser = new ApplicationUser { Email = "lawyer@example.test" }
        };
        var plan = new Subscription { Name = "Basic", Price = 500, DurationDays = 30 };
        var payment = new Payment
        {
            Lawyer = lawyer,
            Subscription = plan,
            TransactionId = orderId,
            Amount = 500,
            Status = initialStatus,
            Created = DateTime.UtcNow.AddMinutes(-10)
        };
        _dbContext.Payments.Add(payment);
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();

        var unitOfWork = new UnitOfWork(_dbContext, CreateUserManager());
        var email = new Mock<IEmailService>(MockBehavior.Strict);
        var subscriptions = new SubscriptionService(unitOfWork, NullLogger<SubscriptionService>.Instance, email.Object);
        var backgroundJobs = new Mock<IBackgroundJobClient>();
        var queuedConfirmations = new List<Job>();
        backgroundJobs.Setup(client => client.Create(It.IsAny<Job>(), It.IsAny<EnqueuedState>()))
            .Callback((Job job, IState _) => queuedConfirmations.Add(job))
            .Returns("confirmation-job");
        var sut = new PaymobService(unitOfWork, subscriptions, _httpClientFactoryMock.Object,
            _settings, _loggerMock.Object, backgroundJobs.Object);

        var disconnected = new CancellationToken(canceled: true);
        using var payload = JsonDocument.Parse("""
            {"obj":{"amount_cents":50000,"currency":"EGP","id":42,"order":{"id":99,"merchant_order_id":"test-order"},"success":true}}
            """);
        var processing = useBrowserCallback
            ? await sut.HandleLocalGetCallbackAsync(orderId, true, "signed-fields", Sign("signed-fields"), new GatewayReceipt("42", "50000", "EGP"), disconnected)
            : await sut.HandleServerCallbackAsync(Sign("50000EGP4299true"), payload.RootElement, disconnected);
        var retry = await sut.HandleServerCallbackAsync(Sign("50000EGP4299true"), payload.RootElement, disconnected);

        processing.Succeeded.Should().BeTrue();
        retry.Succeeded.Should().BeTrue();
        var subscription = Assert.Single(await _dbContext.LawyerSubscriptions.AsNoTracking().ToListAsync());
        subscription.IsActive.Should().BeTrue();
        subscription.LawyerId.Should().Be(lawyer.Id);
        (await _dbContext.Payments.AsNoTracking().SingleAsync()).Status.Should().Be(PaymentStatus.Success);
        var confirmation = Assert.Single(queuedConfirmations);
        confirmation.Method.Name.Should().Be(nameof(ISubscriptionService.SendSubscriptionConfirmationAsync));
        confirmation.Args[0].Should().Be(subscription.Id);

        email.Setup(service => service.SendEmailAsync(
            "lawyer@example.test", It.IsAny<string>(), It.IsAny<string>(), "SubscriptionConfirmation",
            subscription.Id.ToString(), lawyer.ApplicationUser.Id, It.IsAny<string>(), It.IsAny<string>(),
            It.IsAny<CancellationToken>())).ReturnsAsync(false);
        var delivery = confirmation.Method.CreateDelegate<Func<Guid, CancellationToken, Task>>(subscriptions);
        await delivery((Guid)confirmation.Args[0], CancellationToken.None);

        (await _dbContext.LawyerSubscriptions.AsNoTracking().SingleAsync()).IsActive.Should().BeTrue();
        (await _dbContext.Payments.AsNoTracking().SingleAsync()).Status.Should().Be(PaymentStatus.Success);
    }

    [Fact]
    public async Task LateSuccess_AfterAnotherActivation_PreservesNewSubscriptionAndRecordsConflict()
    {
        var order = new Payment
        {
            LawyerId = Guid.NewGuid(), SubscriptionId = 3, TransactionId = "late",
            Amount = 500, Status = PaymentStatus.Expired, Created = DateTime.UtcNow.AddMinutes(-20)
        };
        var current = new LawyerSubscription
        {
            LawyerId = order.LawyerId, SubscriptionId = 4, IsActive = true,
            StartDate = DateTime.UtcNow, EndDate = DateTime.UtcNow.AddMonths(1)
        };
        _dbContext.AddRange(order, current);
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();
        using var payload = JsonDocument.Parse("""
            {"obj":{"amount_cents":50000,"currency":"EGP","id":42,"order":{"id":99,"merchant_order_id":"late"},"success":true}}
            """);
        var gateway = CreateSut();
        for (var i = 0; i < 2; i++)
        {
            var response = await gateway.HandleServerCallbackAsync(Sign("50000EGP4299true"), payload.RootElement, default);
            response.Succeeded.Should().BeTrue();
        }
        var history = (await gateway.GetPaymentHistoryAsync(order.LawyerId, default)).Data!.Data;
        history.Should().ContainSingle(p => p.TransactionId == "late" && p.Status == "NeedsReview");
        (await _dbContext.LawyerSubscriptions.AsNoTracking().SingleAsync()).Id.Should().Be(current.Id);
        (await _dbContext.Payments.AsNoTracking().SingleAsync()).PaymobTransactionId.Should().Be("42");
    }

    [Theory]
    [InlineData(50000, "42", PaymentStatus.Refunded, false)]
    [InlineData(10000, "42", PaymentStatus.NeedsReview, true)]
    [InlineData(50000, "77", PaymentStatus.Success, true)]
    public async Task Refund_EndsThePaidTermOnlyWhenFullAndForTheSamePayment(int cents, string parent, PaymentStatus expected, bool stillActive)
    {
        var plan = new Subscription { Name = "Basic", Price = 500, DurationDays = 30 };
        var payment = new Payment
        {
            LawyerId = Guid.NewGuid(), Subscription = plan, TransactionId = "refunded", PaymobTransactionId = "42",
            Amount = 500, Status = PaymentStatus.Success, Created = DateTime.UtcNow.AddDays(-2)
        };
        _dbContext.AddRange(payment, new LawyerSubscription
        {
            LawyerId = payment.LawyerId, Subscription = plan, IsActive = true,
            StartDate = DateTime.UtcNow.AddDays(-2), EndDate = DateTime.UtcNow.AddDays(28)
        });
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();
        using var payload = JsonDocument.Parse($$$"""
            {"obj":{"amount_cents":{{{cents}}},"currency":"EGP","has_parent_transaction":true,"id":43,"is_refund":true,"parent_transaction":{{{parent}}},"order":{"id":99,"merchant_order_id":"refunded"},"success":true}}
            """);

        for (var i = 0; i < 2; i++)
            await CreateSut().HandleServerCallbackAsync(Sign($"{cents}EGPtrue4399true"), payload.RootElement, default);

        (await _dbContext.Payments.AsNoTracking().SingleAsync()).Status.Should().Be(expected);
        (await _dbContext.LawyerSubscriptions.AsNoTracking().SingleAsync()).IsActive.Should().Be(stillActive);
    }

    [Fact]
    public async Task RefundOfAnUnfinishedPayment_NeverActivatesASubscription()
    {
        _dbContext.Add(new Payment
        {
            LawyerId = Guid.NewGuid(), Subscription = new Subscription { Name = "Basic", Price = 500, DurationDays = 30 },
            TransactionId = "refunded", Amount = 500, Status = PaymentStatus.Expired, Created = DateTime.UtcNow.AddHours(-3)
        });
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();
        using var payload = JsonDocument.Parse("""
            {"obj":{"amount_cents":50000,"currency":"EGP","has_parent_transaction":true,"id":43,"is_void":true,"parent_transaction":42,"order":{"id":99,"merchant_order_id":"refunded"},"success":true}}
            """);
        (await CreateSut().HandleServerCallbackAsync(Sign("50000EGPtrue4399true"), payload.RootElement, default)).Succeeded.Should().BeTrue();
        (await _dbContext.Payments.AsNoTracking().SingleAsync()).Status.Should().Be(PaymentStatus.Refunded);
        _subscriptionServiceMock.VerifyNoOtherCalls();
    }

    [Fact]
    public async Task RetryCooldown_DoesNotShortenCheckoutLifetimeOrHideAConfirmedPayment()
    {
        var owner = Guid.NewGuid();
        var now = DateTime.UtcNow;
        _dbContext.AddRange(
            new Payment { LawyerId = owner, Created = now.AddMinutes(-6), TransactionId = "retry" },
            new Payment { LawyerId = owner, Created = now.AddHours(-2), TransactionId = "expired" },
            new Payment { LawyerId = owner, Created = now.AddDays(-1), TransactionId = "paid", Status = PaymentStatus.Success });
        await _dbContext.SaveChangesAsync();
        var service = CreateSut();
        var page = (await service.GetPaymentHistoryAsync(owner, default)).Data!;
        page.Data.Select(p => p.Status).Should().Equal("Pending", "Expired", "Success");
        var expired = await service.GetPaymentStatusByTransactionIdAsync("expired", owner, default);
        expired.Data!.Status.Should().Be("Expired");
    }

    private string Sign(string signedFields) =>
        Convert.ToHexString(HMACSHA512.HashData(Encoding.UTF8.GetBytes(_settings.Value.HMAC),
            Encoding.UTF8.GetBytes(signedFields)));

    public void Dispose()
    {
        _dbContext.Database.EnsureDeleted();
        _dbContext.Dispose();
    }

    [Fact]
    public async Task Office_access_follows_active_terms_even_with_no_points_and_survives_independent_expiry()
    {
        var lawyer = new Core.Models.Lawyer { ApplicationUser = new ApplicationUser { FullName = "محام" } };
        _dbContext.Add(lawyer);
        await _dbContext.SaveChangesAsync();
        var service = Plans();
        var access = new OfficeAccess(_dbContext);
        (await access.Configure(true, default)).Should().BeFalse();
        var office = (await service.CreatePlanAsync(new() { Name = "مكتب", Product = "Office", Price = 160,
            DurationDays = 30, AiRequestsLimit = 500, YearlyPrice = 1200, YearlyDurationDays = 360 }, default)).Data!;
        office.AiRequestsLimit.Should().Be(0);
        var ai = (await service.CreatePlanAsync(new() { Name = "مهني", Price = 299, DurationDays = 30, AiRequestsLimit = 5 }, default)).Data!;
        (await access.Configure(true, default)).Should().BeTrue();
        (await access.Status(lawyer.Id,default)).CanWrite.Should().BeFalse();
        var term = (await service.ActivateSubscriptionAsync(lawyer.Id, office.Id,"yearly",default)).Data!;
        (term.EndDate-term.StartDate).TotalDays.Should().Be(360);
        (await service.CheckAiRequestAvailability(lawyer.Id)).Should().BeFalse();
        var points = (await service.ActivateSubscriptionAsync(lawyer.Id, ai.Id,"monthly",default)).Data!;
        points.UsedAiRequests = 5;
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();
        var active = await access.Status(lawyer.Id,default);
        active.Included.Should().BeTrue();
        active.OfficeUntil.Should().Be(term.EndDate);
        (await service.GetLawyerPlanAsync(lawyer.Id,default)).Data!.SubscriptionId.Should().Be(ai.Id);
        (await service.EditLawyerSubscriptionAsync(term.Id, default)).Succeeded.Should().BeTrue();
        (await access.Status(lawyer.Id,default)).CanWrite.Should().BeTrue();
        _dbContext.ChangeTracker.Clear();
        (await service.EditLawyerSubscriptionAsync(points.Id,default)).Succeeded.Should().BeTrue();
        (await access.Status(lawyer.Id,default)).CanWrite.Should().BeFalse();
    }

}
