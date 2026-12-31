using Lawyer.Application.Common.Interface;
using Lawyer.Application.Services.Knowledge;
using Lawyer.Application.IServices.AI;
using Lawyer.Core.Enum;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using System.Net;
using Lawyer.Core.Exceptions;

namespace Lawyer.Application.Services.AI
{
    public class AIProviderFactory : IAIProviderFactory
    {
        private readonly ILogger<AIProviderFactory> _logger;
        private readonly IApplicationDbContext _db;
        private readonly Dictionary<string, IAIProvider> _providers;
        private const string FallbackModel = "gemini-3.5-flash";
        private readonly string _defaultModel;
        private readonly IAIProvider _stageProvider;
        private readonly LegalKnowledge _knowledge;

        public AIProviderFactory(
            IConfiguration configuration,
            ILogger<AIProviderFactory> _logger,
            IApplicationDbContext db,
            GeminiProvider geminiProvider,
            OpenAIProvider openAIProvider)
        {
            this._logger = _logger;
            this._db = db;
            _defaultModel = configuration["Gemini:Model"] ?? FallbackModel;

            _providers = new Dictionary<string, IAIProvider>(StringComparer.OrdinalIgnoreCase)
            {
                { "Gemini", geminiProvider },
                { "Google", geminiProvider },
                { "OpenAI", openAIProvider }
            };
            _stageProvider = new StageAIProvider(_providers, this._logger);
            _knowledge = new LegalKnowledge(configuration);
            _stageProvider = WithKnowledge(_stageProvider);
        }

        private IAIProvider WithKnowledge(IAIProvider provider) =>
            _knowledge.Enabled ? new GroundedProvider(provider, _knowledge) : provider;

        public IAIProvider GetProvider()
        {
            return _stageProvider;
        }

        public IAIProvider GetProvider(string providerName)
        {
            if (string.IsNullOrWhiteSpace(providerName))
            {
                _logger.LogWarning("Provider name is empty, defaulting to Gemini");
                providerName = "Gemini";
            }

            if (_providers.TryGetValue(providerName, out var provider))
            {
                _logger.LogInformation("Using AI provider: {Provider}", provider.ProviderName);
                return WithKnowledge(provider);
            }

            _logger.LogWarning("Unknown provider '{Provider}', defaulting to Gemini", providerName);
            return WithKnowledge(_providers["Gemini"]);
        }

        public IEnumerable<string> GetAvailableProviders()
        {
            return _providers.Keys.Where(p => !string.Equals(p, "Google", StringComparison.OrdinalIgnoreCase));
        }

        // Workers may run in separate processes. Read the committed stage choice for each job.
        public async Task<string> GetModelForStepAsync(AiStepType stepType) =>
            await _db.AiStageModelConfigs.AsNoTracking()
                .Where(c => c.StepType == stepType)
                .Select(c => c.ModelIdentifier)
                .SingleOrDefaultAsync()
            ?? (stepType == AiStepType.LibraryChat ? await GetModelForStepAsync(AiStepType.Chat) : _defaultModel);

        private sealed class StageAIProvider : IAIProvider
        {
            private readonly IReadOnlyDictionary<string, IAIProvider> _providers;
            private readonly ILogger _logger;
            private const int MaxRetries = 3;

            public StageAIProvider(IReadOnlyDictionary<string, IAIProvider> providers, ILogger logger)
            {
                _providers = providers;
                _logger = logger;
            }

            public string ProviderName => "Stage provider";

            public async Task<Result<AIResponse>> SendChatCompletionAsync(
                string systemPrompt,
                string userPrompt,
                AIRequestOptions options,
                CancellationToken cancellationToken)
            {
                if (OpenAiModelCatalog.IsTextModel(options.Model))
                    return await _providers["OpenAI"].SendChatCompletionAsync(systemPrompt, userPrompt, options, cancellationToken);
                if (options.Model != null && !options.Model.StartsWith("gemini-", StringComparison.OrdinalIgnoreCase))
                    return Result<AIResponse>.Error(HttpStatusCode.BadRequest, "نموذج غير مدعوم لهذه الخطوة.");
                var provider = _providers["Gemini"];

                Result<AIResponse>? lastResult = null;

                for (var attempt = 1; attempt <= MaxRetries; attempt++)
                {
                    var result = await provider.SendChatCompletionAsync(systemPrompt, userPrompt, options, cancellationToken);
                    if (result.Succeeded)
                        return result;

                    lastResult = result;

                    if (!IsTransient(result.StatusCode))
                    {
                        _logger.LogWarning("AI provider Gemini failed with non-transient error ({StatusCode}); will not retry.", result.StatusCode);
                        break;
                    }

                    if (attempt < MaxRetries)
                    {
                        var delay = TimeSpan.FromSeconds(Math.Pow(2, attempt)); // 2s, 4s, 8s
                        _logger.LogWarning(
                            "AI provider Gemini failed transiently ({StatusCode}); retrying in {Delay}s (attempt {Attempt}/{MaxRetries}).",
                            result.StatusCode, delay.TotalSeconds, attempt, MaxRetries);
                        await Task.Delay(delay, cancellationToken);
                    }
                    else
                    {
                        _logger.LogError(
                            "AI provider Gemini failed after {MaxRetries} attempts ({StatusCode}).",
                            MaxRetries, result.StatusCode);
                    }
                }

                return lastResult ?? Result<AIResponse>.Error(HttpStatusCode.BadGateway, "Gemini provider is not available");
            }

            private static bool IsTransient(HttpStatusCode statusCode) =>
                statusCode == HttpStatusCode.TooManyRequests ||
                statusCode == HttpStatusCode.BadGateway ||
                statusCode == HttpStatusCode.ServiceUnavailable ||
                statusCode == HttpStatusCode.GatewayTimeout ||
                statusCode == HttpStatusCode.InternalServerError;
        }
    }
}
