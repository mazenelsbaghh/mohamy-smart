using System.Text.Json;
using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services.AI;
using Lawyer.Application.Services.Knowledge;
using Lawyer.Core.Enum;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Lawyer.Tests.Services;

// Opt-in only: real model, public legal questions, no user or case data.
public class LiveLibraryChatTests
{
    private sealed class Clients : IHttpClientFactory { public HttpClient CreateClient(string name) => new(); }
    private sealed class PaidFactAttribute : FactAttribute
    {
        public PaidFactAttribute() { if (Environment.GetEnvironmentVariable("LIBRARY_CHAT_QUESTIONS") == null) Skip = "Opt-in real provider test"; }
    }

    // Keeps what the reader was asked and returned, for scoring.
    private sealed class Recorder(ILegalKnowledge inner) : ILegalKnowledge
    {
        public EvidencePacket? Packet; public string Asked = "";
        public async Task<EvidencePacket> RetrieveAsync(AiStepType step, string text, DateOnly? asOf, CancellationToken ct)
        { Asked = text; return Packet = await inner.RetrieveAsync(step, text, asOf, ct); }
    }

    [PaidFact]
    public async Task Answer_public_questions()
    {
        string Env(string name) => Environment.GetEnvironmentVariable(name)!;
        var root = Env("LIBRARY_ROOT");
        var config = new ConfigurationBuilder().AddJsonFile(Env("LIBRARY_CHAT_CONFIG")).AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["LegalKnowledge:Enabled"] = "true",
            ["LegalKnowledge:Python"] = Path.Combine(root, "output/legal-knowledge/reader-env/bin/python"),
            ["LegalKnowledge:Reader"] = Path.Combine(root, "scripts/knowledge/retrieve_all.py"),
            ["LegalKnowledge:Data"] = Path.Combine(root, "output/legal-library")
        }).Build();
        var questions = JsonSerializer.Deserialize<string[]>(await File.ReadAllTextAsync(Env("LIBRARY_CHAT_QUESTIONS")))!;
        var results = new object[questions.Length];
        await Parallel.ForEachAsync(Enumerable.Range(0, questions.Length), new ParallelOptions { MaxDegreeOfParallelism = 1 }, async (i, ct) =>
        {
            var knowledge = new Recorder(new LegalKnowledge(config));
            var provider = new GroundedProvider(new GeminiProvider(new Clients(), config, NullLogger<GeminiProvider>.Instance), knowledge);
            await Task.Delay(int.Parse(Environment.GetEnvironmentVariable("LIBRARY_CHAT_PAUSE_MS") ?? "0"), ct);
            var timer = System.Diagnostics.Stopwatch.StartNew();
            var reply = await provider.SendChatCompletionAsync("أنت المساعد القانوني لمنصة محامي سمارت. أجب بالعربية نصًا عاديًا بلا Markdown.", questions[i],
                AIRequestOptions.Default with { StepType = AiStepType.Chat, OnlyLibrary = true, Model = Env("LIBRARY_CHAT_MODEL") }, ct);
            results[i] = new { question = questions[i], knowledge.Asked, ids = knowledge.Packet?.Sources.Select(s => s.Id), reply.Succeeded, reply.Message,
                text = reply.Data?.Content, cited = reply.Data?.Sources.Select(s => s.Label), reply.Data?.Unverified, reply.Data?.Usage, timer.ElapsedMilliseconds };
        });
        await File.WriteAllTextAsync(Env("LIBRARY_CHAT_QUESTIONS") + ".out", JsonSerializer.Serialize(results));
    }
}
