using Lawyer.Application.IServices.AI;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace Lawyer.Application.Services.AI;

public sealed class OpenAIProvider(IHttpClientFactory clients, OpenAiModelCatalog catalog,
    IConfiguration configuration, ILogger<OpenAIProvider> logger) : IAIProvider
{
    public string ProviderName => "OpenAI";

    public async Task<Result<AIResponse>> SendChatCompletionAsync(string systemPrompt, string userPrompt,
        AIRequestOptions options, CancellationToken cancellationToken)
    {
        var model = options.Model ?? configuration["OpenAI:Model"] ?? "gpt-4.1-mini";
        if (!OpenAiModelCatalog.IsTextModel(model))
            return Result<AIResponse>.Error(HttpStatusCode.BadRequest, "نموذج OpenAI غير مدعوم.");
        var key = await catalog.KeyAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(key))
            return Result<AIResponse>.Error(HttpStatusCode.ServiceUnavailable, "مفتاح OpenAI غير متاح. راجع إعدادات النماذج.");

        try
        {
            using var client = clients.CreateClient("OpenAI");
            using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/responses");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            // Reasoning models may reject temperature. Output limits include reasoning tokens.
            var limit = model.StartsWith("gpt-4o") ? 16384 : model.StartsWith("gpt-4.1") ? 32768 : 65536;
            if (options.StepType == AiStepType.FactAnalysis)
                systemPrompt += "\nRequired JSON schema:\n" + FactAnalysisSchema.Response.ToJsonString();
            request.Content = JsonContent.Create(new
            {
                model,
                store = false,
                instructions = (options.Grounded ? "" : GeminiProvider.LegalContextPrefix) + systemPrompt + GeminiProvider.DataBoundary,
                input = userPrompt,
                max_output_tokens = Math.Min(options.MaxTokens, limit)
            });
            using var response = await client.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                // Provider errors can echo credentials or case text. Do not forward the body.
                logger.LogWarning("OpenAI returned HTTP {StatusCode} for {Model}", (int)response.StatusCode, model);
                return Result<AIResponse>.Error(HttpStatusCode.BadGateway, "تعذّر تنفيذ الطلب باستخدام نموذج OpenAI المحدد.");
            }
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
            var root = doc.RootElement;
            if (!root.TryGetProperty("status", out var status) || status.GetString() != "completed" ||
                !root.TryGetProperty("output", out var output) || output.ValueKind != JsonValueKind.Array)
                return Result<AIResponse>.Error(HttpStatusCode.BadGateway, "لم يكتمل رد OpenAI.");

            var parts = new List<string>();
            foreach (var item in output.EnumerateArray())
            {
                if (!item.TryGetProperty("type", out var type) || type.GetString() != "message") continue;
                foreach (var part in item.GetProperty("content").EnumerateArray())
                {
                    if (part.GetProperty("type").GetString() == "output_text" &&
                        part.GetProperty("text").GetString() is { Length: > 0 } text)
                        parts.Add(text);
                }
            }
            var content = string.Join("\n", parts);
            if (string.IsNullOrWhiteSpace(content))
                return Result<AIResponse>.Error(HttpStatusCode.BadGateway, "لم يُرجع OpenAI نصًا صالحًا.");
            AIUsageMetadata? usage = null;
            if (root.TryGetProperty("usage", out var tokens) && tokens.ValueKind == JsonValueKind.Object)
            {
                int Count(string field) => tokens.TryGetProperty(field, out var value) && value.TryGetInt32(out var count) ? count : 0;
                var input = Count("input_tokens");
                var generated = Count("output_tokens");
                usage = new(input, generated, Math.Max(Count("total_tokens"), input + generated));
            }
            return Result<AIResponse>.Success(new AIResponse(content, usage));
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested &&
            ex is HttpRequestException or OperationCanceledException or JsonException or InvalidOperationException or KeyNotFoundException)
        {
            logger.LogWarning("OpenAI request failed for {Model} ({ErrorType})", model, ex.GetType().Name);
            return Result<AIResponse>.Error(HttpStatusCode.BadGateway, "تعذّر الحصول على رد صالح من OpenAI.");
        }
    }
}
