using System.Net;
using System.Text;
using Lawyer.Application.IServices;
using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services;
using Lawyer.Application.Services.SmartAnalysis;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Infrastructure.Persistence.Repositories;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace Lawyer.Tests.Helpers;

/// <summary>One lawyer with one case, ten points and the real accounting service. Open() is another request or server.</summary>
public sealed class AiTestOffice : IDisposable
{
    private readonly DbContextOptions<AppDbContext> _options = new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase($"AiTestOffice-{Guid.NewGuid()}")
        .ConfigureWarnings(w => w.Ignore(InMemoryEventId.TransactionIgnoredWarning)).Options;
    private readonly List<AppDbContext> _open = [];

    public Guid UserId { get; } = Guid.NewGuid();
    public Guid LawyerId { get; } = Guid.NewGuid();
    public Guid CaseId { get; } = Guid.NewGuid();
    public Guid ClientId { get; } = Guid.NewGuid();
    public Guid SubscriptionId { get; } = Guid.NewGuid();
    public Mock<IAIProvider> Provider { get; } = new();
    public Mock<IAIProviderFactory> Providers { get; } = new();
    public Mock<ICaseAccessValidator> Access { get; } = new();

    public AiTestOffice()
    {
        using var db = new AppDbContext(_options);
        var user = new ApplicationUser { Id = UserId, FullName = "محامٍ تجريبي", UserType = UserType.Lawyer, IsActive = true };
        var lawyer = new Core.Models.Lawyer { Id = LawyerId, ApplicationUserId = UserId, ApplicationUser = user };
        user.Lawyer = lawyer;
        db.AddRange(user, lawyer,
            new Case { Id = CaseId, LawyerId = LawyerId, Title = "قضية", Number = "77", Court = "محكمة تجريبية", CaseType = new CaseType { Id = 1, Title = "مدني" } },
            new Client { Id = ClientId, LawyerId = LawyerId, ClientName = "موكل تجريبي" },
            new LawyerSubscription
            {
                Id = SubscriptionId, LawyerId = LawyerId, IsActive = true,
                Subscription = new Subscription { Id = 1, Name = "باقة", Product = "AI", AiRequestsLimit = 10, DurationDays = 30 },
                StartDate = DateTime.UtcNow.AddDays(-1), EndDate = DateTime.UtcNow.AddDays(29)
            });
        db.SaveChanges();

        Providers.Setup(x => x.GetProvider()).Returns(Provider.Object);
        Providers.Setup(x => x.GetModelForStepAsync(It.IsAny<AiStepType>())).ReturnsAsync("test-model");
        Access.Setup(x => x.ValidateAsync(It.IsAny<Guid>(), It.IsAny<string>(), false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<bool>.Success(data: true));
    }

    public AppDbContext Open()
    {
        var db = new AppDbContext(_options);
        _open.Add(db);
        return db;
    }

    public static UnitOfWork Unit(AppDbContext db) => new(db, MockUserManager.Create().Object);

    public void Answer(params string[] answers)
    {
        var queue = new Queue<string>(answers);
        Provider.Setup(x => x.SendChatCompletionAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<AIRequestOptions>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => Reply(queue.Count > 1 ? queue.Dequeue() : queue.Peek()));
    }

    public static Result<AIResponse> Reply(string text) => Result<AIResponse>.Success(new AIResponse(text, new AIUsageMetadata(1, 1, 2)));

    public async Task<AiJob> SubmitHeldJobAsync(AiStepType step)
    {
        await using var db = new AppDbContext(_options);
        var job = new AiJob { CaseId = CaseId, StepType = step };
        db.AiJobs.Add(job);
        (await new AiPointAccountingService(db).ReserveJobStartAsync(job, LawyerId, default)).Succeeded.Should().BeTrue();
        await db.SaveChangesAsync();
        return job;
    }

    /// <summary>The stored balance and the ledger must always agree.</summary>
    public async Task ShouldHaveUsedAsync(int points, int charges)
    {
        await using var db = new AppDbContext(_options);
        var rows = await db.AiPointTransactions.AsNoTracking().ToListAsync();
        rows.Count(x => x.TransactionType == AiPointTransactionType.Charge).Should().Be(charges);
        rows.Sum(x => x.TransactionType switch
        {
            AiPointTransactionType.Charge or AiPointTransactionType.Hold => x.Points,
            AiPointTransactionType.Restore => -x.Points,
            _ => 0
        }).Should().Be(points);
        (await db.LawyerSubscriptions.AsNoTracking().SingleAsync()).UsedAiRequests.Should().Be(points);
    }

    public static IPromptService Prompts()
    {
        var prompts = new Mock<IPromptService>();
        prompts.Setup(x => x.GetPromptIfExistsAsync(It.IsAny<string>(), It.IsAny<CancellationToken>())).ReturnsAsync("تعليمات");
        return prompts.Object;
    }

    public DefenseService Defense(AppDbContext db, ILogger<DefenseService>? logger = null, bool withPoints = true) => new(
        Unit(db), logger ?? NullLogger<DefenseService>.Instance, Providers.Object, Access.Object,
        Mock.Of<IAiUsageTrackingService>(), Prompts(), null, withPoints ? new AiPointAccountingService(db) : null);

    public void Dispose()
    {
        foreach (var db in _open) db.Dispose();
    }
}

/// <summary>Answers HTTP calls from memory and keeps the request bodies. Nothing leaves the machine.</summary>
public sealed class StubHttp(params string[] answers) : HttpMessageHandler, IHttpClientFactory
{
    private int _next;
    public List<string> Bodies { get; } = [];
    public Action? OnCall { get; set; }

    public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        Bodies.Add(await request.Content!.ReadAsStringAsync(cancellationToken));
        OnCall?.Invoke();
        return new(HttpStatusCode.OK)
        {
            Content = new StringContent(answers[Math.Min(_next++, answers.Length - 1)], Encoding.UTF8, "application/json")
        };
    }
}

public sealed class LogLines<T> : ILogger<T>
{
    public List<string> Lines { get; } = [];
    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
    public bool IsEnabled(LogLevel logLevel) => true;
    public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
        Lines.Add(formatter(state, exception) + exception);
}
