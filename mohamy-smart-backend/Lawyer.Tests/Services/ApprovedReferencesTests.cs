using FluentAssertions;
using Lawyer.Application.Services.Knowledge;
using Lawyer.Core.Enum;
using Xunit;

namespace Lawyer.Tests.Services;

public class ApprovedReferencesTests
{
    private const string Approved = """
        {"caseNumber":"1234 لسنة 2025","legalFactsSummary":["سدد 900 جنيه"],"defense":{"legalTexts":[{"lawName":"القانون المدني رقم 131 لسنة 1948","articleNumber":"466","fullText":"إذا باع شخص شيئا"}],
        "cassationPrecedents":[{"appealNumber":"2578","judicialYear":"92","sessionDate":"2023-05-22","fullText":"تطبيقا لنص المادتين 466 ، 467 من القانون المدنى"}]}}
        """;
    private static readonly EvidencePacket Empty = new("مدني", [], [], []);

    [Theory]
    [InlineData("<p>نصت المادة رقم ٤٦٦ من القانون المدني على أنه إذا باع شخص شيئا</p>")]
    [InlineData("<p>وفي ذلك قضت محكمة النقض في الطعن رقم 2578 لسنة 92 ق جلسة 22/5/2023</p>")]
    [InlineData("<p>المادتين 466 و467 في القضية رقم 1234 لسنة 2025</p>")]
    public void The_memo_keeps_the_references_the_lawyer_approved(string html) =>
        new CitationPolicy(Empty, Approved).Apply(html, AiStepType.DefenseMemoDraft).Should().Be(html);

    [Theory]
    [InlineData("<p>المادة 147 من القانون المدني</p>")]
    [InlineData("<p>المادة 900 من القانون المدني</p>")]
    [InlineData("<p>المادتين 466 و468</p>")]
    [InlineData("<p>الطعن رقم 999 لسنة 60 ق</p>")]
    [InlineData("<p>[[L99]]</p>")]
    public void Any_other_reference_is_refused(string html) => FluentActions
        .Invoking(() => new CitationPolicy(Empty, Approved).Apply(html, AiStepType.DefenseMemoDraft)).Should().Throw<InvalidDataException>();

    [Fact]
    public void References_are_found_in_a_stage_result_with_escaped_letters()
    {
        var stored = System.Text.Json.JsonSerializer.Serialize(new { warningBody = "عملاً بحكم (القانون المدني رقم 131 لسنة 1948، المادة 435)" });
        stored.Should().Contain("\\u0627");
        const string html = "{\"documentText\":\"وفقاً للمادة 435 من القانون المدني\"}";
        new CitationPolicy(Empty, stored).Apply(html, AiStepType.LegalWarningAssembly).Should().Contain("435");
    }

    [Fact]
    public void A_court_is_not_quoted_when_nothing_approved_cites_one() => FluentActions
        .Invoking(() => new CitationPolicy(Empty, "وقائع بلا أسانيد").Apply("<p>قضت محكمة النقض بذلك</p>", AiStepType.DefenseMemoDraft))
        .Should().Throw<InvalidDataException>();

    [Fact]
    public void A_second_failure_costs_an_analysis_only_what_has_no_source()
    {
        var law = new LegalSource("L1", "تشريع", "القانون المدني", "https://example.org", "نص", "466");
        var policy = new CitationPolicy(new("مدني", [], [law], []));
        const string raw = """{"text":"البيع قائم. وهو ما استقر عليه قضاء محكمة النقض. لا يجوز للبائع الإبطال.","legal_texts_full":[{"source_id":"L1"},{"source_id":"L9"}],"cassation_precedents_full":[{"source_id":"L1"}]}""";
        FluentActions.Invoking(() => policy.Apply(raw, AiStepType.AnalysisDefense)).Should().Throw<InvalidDataException>();
        var root = System.Text.Json.JsonDocument.Parse(policy.Apply(raw, AiStepType.AnalysisDefense, last: true)).RootElement;
        root.GetProperty("text").GetString().Should().Be("البيع قائم. لا يجوز للبائع الإبطال.");
        root.GetProperty("legal_texts_full").GetArrayLength().Should().Be(1);
        root.GetProperty("cassation_precedents_full").GetArrayLength().Should().Be(0);
        FluentActions.Invoking(() => policy.Apply("<p>المادة 9</p>", AiStepType.DefenseMemoDraft, last: true)).Should().Throw<InvalidDataException>();
    }

    [Fact]
    public void A_rule_already_stated_is_followed_by_its_reference_only()
    {
        var ruling = new LegalSource("Q7", "نقض", "مكتب فني 14", "https://example.org", "بطلان بيع ملك الغير مقرر لمصلحة المشتري وحده", "243", "28", "1963-03-14", "مدني", Level: "official");
        string Memo(string html) => new CitationPolicy(new("مدني", [], [ruling], []), Approved).Apply(html, AiStepType.DefenseMemoDraft);
        Memo("<p>المقرر أن بطلان بيع ملك الغير مقرر لمصلحة المشتري وحده [[Q7]]</p>").Should().Contain("الطعن رقم 243").And.NotContain("مفاد منشور");
        Memo("<p>وفي ذلك [[Q7]]</p>").Should().Contain("مفاد منشور").And.Contain("مقرر لمصلحة المشتري");
    }
}
