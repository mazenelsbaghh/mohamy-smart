using Lawyer.API.Extensions;
using Lawyer.Application.Dtos.AiModelConfig;
using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services;
using Lawyer.Application.Services.AI;
using Lawyer.Core.Enum;
using Lawyer.Infrastructure.Persistence;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using System.Net;
using System.Text.Json;

namespace Lawyer.Tests.Services;

public sealed class OpenAiStageTests : IDisposable
{
    private const string Key = "sk-proj-test-placeholder";
    private const string Models = """
        {"data":[{"id":"gpt-4.1-mini","created":100},{"id":"gpt-6.3-astra","created":303},
          {"id":"gpt-5.4-mini","created":180},{"id":"gpt-4.1-mini","created":90},
          {"id":"gpt-5.4","shutdown_date":"2020-01-01"},{"id":"gpt-image-1"},
          {"id":"gpt-4o-audio-preview"},{"id":"gpt-4o-mini-tts"},{"id":"text-embedding-3-small"}]}
        """;
    private readonly AppDbContext db = new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
    private readonly IConfiguration configuration = new ConfigurationBuilder().Build();
    private readonly FakeOpenAi http = new();
    private readonly OpenAiKeyProtector protector = new(new EphemeralDataProtectionProvider());
    private OpenAiModelCatalog Catalog => new(db, http, configuration, protector, NullLogger<OpenAiModelCatalog>.Instance);
    private AiModelConfigService Settings => new(db, Catalog, configuration, NullLogger<AiModelConfigService>.Instance);
    private AIProviderFactory Factory => new(configuration, NullLogger<AIProviderFactory>.Instance, db,
        new GeminiProvider(http, configuration, NullLogger<GeminiProvider>.Instance),
        new OpenAIProvider(http, Catalog, configuration, NullLogger<OpenAIProvider>.Instance));

    [Fact]
    public async Task Save_verifies_encrypts_and_refreshes_without_exposing_credentials()
    {
        (await Catalog.StatusAsync(default)).Configured.Should().BeFalse();
        (await Catalog.RefreshAsync(null, default)).Succeeded.Should().BeFalse();
        http.Calls.Should().BeEmpty();
        http.Reply = Models;
        var result = await Catalog.RefreshAsync(Key, default);
        result.Data!.Models.Should().Equal("gpt-6.3-astra", "gpt-5.4-mini", "gpt-4.1-mini");
        JsonSerializer.Serialize(result).Should().NotContain(Key);
        var stored = await db.OpenAiSettings.SingleAsync();
        stored.ProtectedApiKey.Should().NotContain(Key);
        protector.Unprotect(stored.ProtectedApiKey!).Should().Be(Key);
        db.ChangeTracker.Clear();
        var status = await Catalog.StatusAsync(default);
        status.Configured.Should().BeTrue();
        JsonSerializer.Serialize(status).Should().NotContain(Key);
        http.Reply = """{"data":[{"id":"gpt-6.4-sol","created":504}]}""";
        (await Catalog.RefreshAsync(null, default)).Data!.Models.Should().Equal("gpt-6.4-sol");
        http.Calls.Should().HaveCount(2).And.OnlyContain(call =>
            call.Path == "https://api.openai.com/v1/models" && call.Token == Key && call.Body == null);
    }

    [Fact]
    public async Task Library_questions_follow_the_chat_model_until_the_admin_chooses_one()
    {
        db.AiStageModelConfigs.Add(new() { StepType = AiStepType.Chat, ModelIdentifier = "gemini-3.1-pro-preview" });
        await db.SaveChangesAsync();
        async Task<string> Shown() => (await Settings.GetAllConfigsAsync(default)).Data!.Single(c => c.StepType == (int)AiStepType.LibraryChat).ModelIdentifier;
        (await Shown()).Should().Be("gemini-3.1-pro-preview");
        (await Factory.GetModelForStepAsync(AiStepType.LibraryChat)).Should().Be("gemini-3.1-pro-preview");
        (await Settings.UpdateConfigsAsync(new() { Configs = [new() { StepType = (int)AiStepType.LibraryChat, ModelIdentifier = "gemini-3.5-flash" }] }, "admin", default))
            .Succeeded.Should().BeTrue();
        (await Shown()).Should().Be("gemini-3.5-flash");
        (await Factory.GetModelForStepAsync(AiStepType.LibraryChat)).Should().Be("gemini-3.5-flash");
        (await Factory.GetModelForStepAsync(AiStepType.Chat)).Should().Be("gemini-3.1-pro-preview");
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, "sk-proj-invalid-key")]
    [InlineData(HttpStatusCode.Forbidden, "denied")]
    [InlineData(HttpStatusCode.OK, "invalid-json")]
    [InlineData(HttpStatusCode.OK, "{\"data\":[]}")]
    public async Task Failed_key_rotation_keeps_current_key_and_models(HttpStatusCode code, string response)
    {
        http.Reply = Models;
        var saved = (await Catalog.RefreshAsync(Key, default)).Data!;
        http.Code = code;
        http.Reply = response;
        var failed = await Catalog.RefreshAsync("sk-proj-invalid-key", default);
        failed.Succeeded.Should().BeFalse();
        JsonSerializer.Serialize(failed).Should().NotContain("sk-proj-invalid-key");
        (await Catalog.StatusAsync(default)).Should().BeEquivalentTo(saved);
        protector.Unprotect((await db.OpenAiSettings.SingleAsync()).ProtectedApiKey!).Should().Be(Key);
    }

    [Fact]
    public async Task Stage_choices_are_validated_and_submitted_to_the_selected_provider()
    {
        var settings = Settings;
        var factory = Factory;
        Task<Core.Exceptions.Result<List<AiStageModelConfigDto>>> Save(string id) =>
            settings.UpdateConfigsAsync(new UpdateAiModelConfigRequest
            {
                Configs = [new() { StepType = (int)AiStepType.WorkflowReview, ModelIdentifier = id }]
            }, "admin", default);
        (await Save("gpt-6.3-astra")).Succeeded.Should().BeFalse();
        http.Reply = Models;
        await Catalog.RefreshAsync(Key, default);
        (await Save("gpt-image-1")).Succeeded.Should().BeFalse();
        (await Save("gpt-5.5")).Succeeded.Should().BeFalse();
        (await Save("gpt-6.3-astra")).Succeeded.Should().BeTrue();
        var selected = await factory.GetModelForStepAsync(AiStepType.WorkflowReview);
        selected.Should().Be("gpt-6.3-astra");
        (await factory.GetModelForStepAsync(AiStepType.Chat)).Should().StartWith("gemini-");
        http.Reply = """
            {"status":"completed","output":[{"type":"reasoning"},{"type":"message","content":[{"type":"output_text","text":"تم"}]}],
             "usage":{"input_tokens":11,"output_tokens":7,"total_tokens":18}}
            """;
        var response = await factory.GetProvider().SendChatCompletionAsync("تعليمات", "طلب",
            new AIRequestOptions { Model = selected, StepType = AiStepType.WorkflowReview }, default);
        response.Data!.Content.Should().Be("تم");
        response.Data.Usage.Should().Be(new AIUsageMetadata(11, 7, 18));
        var call = http.Calls.Last();
        call.Path.Should().Be("https://api.openai.com/v1/responses");
        call.Token.Should().Be(Key);
        using var json = JsonDocument.Parse(call.Body!);
        json.RootElement.GetProperty("model").GetString().Should().Be(selected);
        json.RootElement.GetProperty("store").GetBoolean().Should().BeFalse();
        json.RootElement.GetProperty("input").GetString().Should().Be("طلب");
        json.RootElement.TryGetProperty("temperature", out _).Should().BeFalse();
        http.Reply = """{"status":"incomplete","output":[]}""";
        (await factory.GetProvider().SendChatCompletionAsync("s", "u", new AIRequestOptions { Model = selected }, default))
            .Succeeded.Should().BeFalse();
        http.Calls.Should().HaveCount(3);
        (await Save("gemini-3.5-flash")).Succeeded.Should().BeTrue();
        (await factory.GetModelForStepAsync(AiStepType.WorkflowReview)).Should().Be("gemini-3.5-flash");
    }

    public void Dispose() { db.Dispose(); http.Dispose(); }

    private sealed class FakeOpenAi : HttpMessageHandler, IHttpClientFactory
    {
        public string Reply { get; set; } = "";
        public HttpStatusCode Code { get; set; } = HttpStatusCode.OK;
        public List<(string Path, string Token, string? Body)> Calls { get; } = [];
        public HttpClient CreateClient(string name)
        {
            name.Should().Be("OpenAI");
            return new(this, disposeHandler: false);
        }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls.Add((request.RequestUri!.AbsoluteUri, request.Headers.Authorization!.Parameter!,
                request.Content == null ? null : await request.Content.ReadAsStringAsync(ct)));
            return new HttpResponseMessage(Code) { Content = new StringContent(Reply) };
        }
    }
}
