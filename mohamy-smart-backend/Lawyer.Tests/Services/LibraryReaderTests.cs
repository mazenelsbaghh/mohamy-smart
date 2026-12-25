using System.Text.Json;
using FluentAssertions;
using Lawyer.Application.Services.Knowledge;
using Lawyer.Core.Enum;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Lawyer.Tests.Services;

// Runs the real local reader over the full library. Skipped where the library has not been built.
public class LibraryReaderTests
{
    private static readonly string? Root = Find();
    private static string? Find()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "output", "legal-library", "statutes.db"))) return d.FullName;
        return null;
    }

    private sealed class LibraryFactAttribute : FactAttribute
    {
        public LibraryFactAttribute() { if (Root == null) Skip = "Local legal library is not built"; }
    }

    [LibraryFact]
    public async Task Every_retrieved_source_can_be_bound_into_a_draft()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["LegalKnowledge:Enabled"] = "true",
            ["LegalKnowledge:Python"] = Path.Combine(Root!, "output", "legal-knowledge", "reader-env", "bin", "python"),
            ["LegalKnowledge:Reader"] = Path.Combine(Root!, "scripts", "knowledge", "retrieve_all.py"),
            ["LegalKnowledge:Data"] = Path.Combine(Root!, "output", "legal-library")
        }).Build();
        var packet = await new LegalKnowledge(config).RetrieveAsync(AiStepType.AnalysisDefense,
            "جناية\nالقبض على المتهم وتفتيشه دون إذن\nDefense Title: بطلان القبض والتفتيش لانتفاء حالة التلبس", null, default);
        packet.Sources.Should().Contain(s => s.IsLaw).And.Contain(s => !s.IsLaw && s.Verbatim).And.Contain(s => !s.Verbatim);
        var policy = new CitationPolicy(packet);
        foreach (var source in packet.Sources)
        {
            var text = JsonDocument.Parse(policy.Apply(JsonSerializer.Serialize(new { text = $"[[{source.Id}]]" }), AiStepType.AnalysisDefense))
                .RootElement.GetProperty("text").GetString();
            text.Should().Contain(source.Body).And.Contain(source.Reference);
            text!.StartsWith('«').Should().Be(source.Verbatim);
        }
    }
}
