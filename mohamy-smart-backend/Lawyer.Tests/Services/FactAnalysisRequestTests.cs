using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services.AI;
using Lawyer.Core.Enum;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using System.Text.Json;

namespace Lawyer.Tests.Services;

public class FactAnalysisRequestTests
{
    [Theory]
    [InlineData(AiStepType.FactAnalysis, true)]
    [InlineData(AiStepType.DefenseMemoDraft, false)]
    public async Task FactAnalysisRequiresStructuredListsWithoutConstrainingMemoHtml(AiStepType step, bool structured)
    {
        using var transport = new CaptureRequest();
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?> { ["Gemini:ApiKey"] = "offline-test" }).Build();
        var provider = new GeminiProvider(transport, configuration, NullLogger<GeminiProvider>.Instance);

        var reply = await provider.SendChatCompletionAsync("تعليمات", "وقائع",
            AIRequestOptions.ForAnalysis with { StepType = step }, default);

        reply.Succeeded.Should().BeTrue();
        using var request = JsonDocument.Parse(transport.Body);
        var config = request.RootElement.GetProperty("generationConfig");
        config.TryGetProperty("responseSchema", out var schema).Should().Be(structured);
        if (!structured) return;

        config.GetProperty("responseMimeType").GetString().Should().Be("application/json");
        var fields = schema.GetProperty("properties");
        var characterization = fields.GetProperty("potential_legal_characterization");
        characterization.GetProperty("required").EnumerateArray().Select(key => key.GetString())
            .Should().Contain("elements_lacking_proof");
        characterization.GetProperty("properties").GetProperty("elements_lacking_proof")
            .GetProperty("type").GetString().Should().Be("array");
        fields.GetProperty("evidence_map").GetProperty("items").GetProperty("properties")
            .TryGetProperty("doesNotProve", out _).Should().BeTrue();
    }

    private sealed class CaptureRequest : HttpMessageHandler, IHttpClientFactory
    {
        public string Body { get; private set; } = "";
        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Body = await request.Content!.ReadAsStringAsync(ct);
            return new HttpResponseMessage
            {
                Content = new StringContent("""{"candidates":[{"content":{"parts":[{"text":"{}"}]}}]}""")
            };
        }
    }
}
