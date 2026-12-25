using Lawyer.Core.Enum;

namespace Lawyer.Application.Services
{
    public static class AiCostCalculator
    {
        private static readonly Dictionary<string, (decimal Input, decimal Output)> Pricing = new()
        {
            ["gemini-3.1-pro-preview"] = (2.00m / 1_000_000, 12.00m / 1_000_000),
            ["gemini-3-flash-preview"] = (0.50m / 1_000_000, 3.00m / 1_000_000),
            ["gemini-3.1-flash-lite-preview"] = (0.25m / 1_000_000, 1.50m / 1_000_000),
            ["gemini-3.5-flash"] = (1.50m / 1_000_000, 9.00m / 1_000_000),
        };

        // Standard text prices per million tokens. https://developers.openai.com/api/docs/pricing/
        // /v1/models does not return prices. Unknown releases must never inherit Gemini rates.
        private static readonly Dictionary<string, (decimal Input, decimal Output)> OpenAiPricing = new()
        {
            ["gpt-6.3-astra"] = (8, 40), ["gpt-6.2-astra"] = (8, 40), ["gpt-6.2-astra-law"] = (8, 40),
            ["gpt-6-astra"] = (10, 50), ["gpt-6.2-sol"] = (2, 10), ["gpt-6.1-sol"] = (2, 10),
            ["gpt-6-sol"] = (2, 10), ["gpt-6.1-terra"] = (1, 5), ["gpt-6-luna"] = (.1m, .5m),
            ["gpt-5.5"] = (5, 30), ["gpt-5.5-pro"] = (30, 180), ["gpt-5.4-pro"] = (30, 180),
            ["gpt-5.4"] = (2.5m, 15), ["gpt-5.4-mini"] = (.75m, 4.5m), ["gpt-5.4-nano"] = (.2m, 1.25m),
            ["gpt-5.2"] = (1.75m, 14), ["gpt-5.2-pro"] = (21, 168), ["gpt-5.1"] = (1.25m, 10),
            ["gpt-5"] = (1.25m, 10), ["gpt-5-pro"] = (15, 120), ["gpt-5-mini"] = (.25m, 2), ["gpt-5-nano"] = (.05m, .4m),
            ["gpt-4.1"] = (2, 8), ["gpt-4.1-mini"] = (.4m, 1.6m), ["gpt-4.1-nano"] = (.1m, .4m),
            ["gpt-4o"] = (2.5m, 10), ["gpt-4o-mini"] = (.15m, .6m),
            ["o3"] = (2, 8), ["o4-mini"] = (1.1m, 4.4m), ["o3-mini"] = (1.1m, 4.4m),
            ["o1"] = (15, 60), ["o1-pro"] = (150, 600), ["o3-pro"] = (20, 80)
        };

        public static decimal CalculateModelCost(string modelIdentifier, int inputTokens, int outputTokens)
        {
            if (!AI.OpenAiModelCatalog.IsTextModel(modelIdentifier))
                return CalculateGeminiCost(modelIdentifier, inputTokens, outputTokens);
            var family = System.Text.RegularExpressions.Regex.Replace(modelIdentifier, @"-\d{4}-\d{2}-\d{2}$", "");
            return OpenAiPricing.TryGetValue(family, out var rates)
                ? (rates.Input * inputTokens + rates.Output * outputTokens) / 1_000_000m
                : 0m;
        }

        private const decimal GoogleVisionPerCall = 1.50m / 1000;

        public static decimal CalculateGeminiCost(string modelIdentifier, int inputTokens, int outputTokens)
        {
            var key = Pricing.Keys.FirstOrDefault(k =>
                modelIdentifier.Contains(k, StringComparison.OrdinalIgnoreCase))
                ?? "gemini-3.5-flash";

            var (inputPrice, outputPrice) = Pricing[key];
            return (inputTokens * inputPrice) + (outputTokens * outputPrice);
        }

        public static decimal CalculateOcrCost() => GoogleVisionPerCall;

        public static string GetModelDisplayName(string modelIdentifier)
        {
            if (AI.OpenAiModelCatalog.IsTextModel(modelIdentifier)) return modelIdentifier;
            if (modelIdentifier.Contains("pro", StringComparison.OrdinalIgnoreCase))
                return "Gemini 3.1 Pro";
            if (modelIdentifier.Contains("gemini-3.5-flash", StringComparison.OrdinalIgnoreCase))
                return "Gemini 3.5 Flash";
            if (modelIdentifier.Contains("flash-lite", StringComparison.OrdinalIgnoreCase))
                return "Gemini 3.1 Flash Lite";
            if (modelIdentifier.Contains("flash", StringComparison.OrdinalIgnoreCase))
                return "Gemini 3 Flash";
            return modelIdentifier;
        }
    }
}
