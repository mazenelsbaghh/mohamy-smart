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

    private static LegalKnowledge Library() => new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["LegalKnowledge:Enabled"] = "true",
        ["LegalKnowledge:Python"] = Path.Combine(Root!, "output", "legal-knowledge", "reader-env", "bin", "python"),
        ["LegalKnowledge:Reader"] = Path.Combine(Root!, "scripts", "knowledge", "retrieve_all.py"),
        ["LegalKnowledge:Data"] = Path.Combine(Root!, "output", "legal-library")
    }).Build());

    [LibraryFact]
    public async Task A_lawyer_can_find_and_open_an_article_and_a_ruling()
    {
        var hits = (await Library().BrowseAsync(new { find = "المادة ١٦٣ مدني" }, default)).EnumerateArray().ToArray();
        hits[0].GetProperty("id").GetString().Should().Be("civil");
        hits[0].GetProperty("item").GetString().Should().Be("163");

        var law = await Library().BrowseAsync(new { law = "civil", item = "431", start = 0 }, default);
        law.GetProperty("articles")[0].GetProperty("body").GetString().Should().Contain("يلتزم البائع بتسليم المبيع");

        var ruling = (await Library().BrowseAsync(new { find = "الطعن 437 لسنة 49" }, default)).EnumerateArray().ToArray();
        ruling.Should().OnlyContain(hit => hit.GetProperty("group").GetString() == "ruling").And.NotBeEmpty();
        var opened = await Library().BrowseAsync(new { ruling = int.Parse(ruling[0].GetProperty("id").GetString()!) }, default);
        opened.GetProperty("passages").GetArrayLength().Should().BePositive();
    }

    [LibraryFact]
    public async Task What_a_step_cites_comes_with_the_link_of_its_source()
    {
        var step = JsonSerializer.Serialize(new { legalRef = "«…» (قانون الخدمة المدنية رقم 81 لسنة 2016، المادة 59)" });
        var source = (await Library().BrowseAsync(new { cited = step }, default)).EnumerateArray().Should().ContainSingle().Subject;
        source.GetProperty("link").GetString().Should().StartWith("https://");
        source.GetProperty("place").GetString().Should().Be("laws/civil_service?item=59");
    }

    [LibraryFact]
    public async Task Odd_searches_and_unknown_laws_return_nothing()
    {
        (await Library().BrowseAsync(new { find = "\"* OR ( NEAR" }, default)).GetArrayLength().Should().Be(0);
        (await Library().BrowseAsync(new { law = "none", start = 0 }, default)).ValueKind.Should().Be(JsonValueKind.Null);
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
