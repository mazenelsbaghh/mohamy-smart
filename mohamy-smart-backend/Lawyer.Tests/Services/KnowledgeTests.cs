using System.Text.Json;
using FluentAssertions;
using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services.Knowledge;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Moq;
using Xunit;

namespace Lawyer.Tests.Services;

public class KnowledgeTests
{
    private static readonly LegalSource Source = new("Q828", "نقض", "نسخة الناشر", "https://example.org/source",
        "مقطع محفوظ للاختبار", "243", "28", "1963-03-14", "مدني");
    private static readonly EvidencePacket Packet = new("مدني", [], [Source], ["نسخة المادة غير معلومة"]);
    private readonly CitationPolicy policy = new(Packet);

    [Fact]
    public void Unverified_deadlines_are_not_exposed_as_calculations()
    {
        var raw = """{"deadline":{"for_defendant_days":12},"lawBasis":{"article_number":"444"},"court":"اسم المحكمة"}""";
        using var json = JsonDocument.Parse(policy.Apply(raw, AiStepType.AppealBriefJudgmentData));
        var result = json.RootElement;
        result.GetProperty("deadline").GetProperty("for_defendant_days").ValueKind.Should().Be(JsonValueKind.Null);
        result.GetProperty("lawBasis").GetProperty("article_number").GetString().Should().BeEmpty();
        result.GetProperty("court").GetString().Should().Be("اسم المحكمة");
    }

    [Fact]
    public void Remove_untrusted_outline_and_request_references_but_enforce_body()
    {
        var raw = """{"keyPoints":["Article 313","طلب الوفاء"],"warningBody":"مضمون","legalReference":"المادة ١١"}""";
        using var json = JsonDocument.Parse(policy.Apply(raw, AiStepType.LegalWarningBodyDraft));
        json.RootElement.GetProperty("keyPoints").GetArrayLength().Should().Be(1);
        json.RootElement.GetProperty("legalReference").GetString().Should().BeEmpty();
        var act = () => policy.Apply(raw.Replace("مضمون", "المادة ٣١٣"), AiStepType.LegalWarningBodyDraft);
        act.Should().Throw<InvalidDataException>();
    }

    [Fact]
    public void Adjacent_bound_citation_requires_the_matching_authority()
    {
        var raw = """{"text":"وفقاً لما استقر عليه قضاء النقض [[Q828]]"}""";
        using var json = JsonDocument.Parse(policy.Apply(raw, AiStepType.AnalysisDefense));
        json.RootElement.GetProperty("text").GetString().Should().Contain(Source.Body);
        foreach (var replacement in new[] { "", "[[L828]]", "[[Q111]]", "في مسألة أخرى [[Q828]]", "رقم 123 [[Q828]]" })
        {
            var act = () => policy.Apply(raw.Replace("[[Q828]]", replacement), AiStepType.AnalysisDefense);
            act.Should().Throw<InvalidDataException>();
        }
    }

    [Fact]
    public void Execution_target_can_differ_from_judgment_court()
    {
        const string facts = "صدر الحكم من محكمة الجيزة الابتدائية. يتقدم الطالب إلى إدارة تنفيذ محكمة الجيزة الجزئية";
        const string raw = """{"documentText":"إلى قاضي التنفيذ بمحكمة الجيزة الابتدائية"}""";
        var act = () => CitationPolicy.CheckScope(AiStepType.ExecRequestAssembly, raw, facts);
        act.Should().Throw<InvalidDataException>();
        CitationPolicy.CheckScope(AiStepType.ExecRequestAssembly, raw.Replace("الابتدائية", "الجزئية"), facts);
        CitationPolicy.CheckScope(AiStepType.ExecRequestAssembly, """{"documentText":"صدر الحكم من محكمة الجيزة الابتدائية"}""", facts);
    }

    [Fact]
    public void Appeal_costs_must_be_requested()
    {
        const string raw = """{"items":["المصروفات عن درجتي التقاضي"]}""";
        var act = () => CitationPolicy.CheckScope(AiStepType.LawsuitRequests, raw, "صحيفة دعوى ابتدائية");
        act.Should().Throw<InvalidDataException>();
        CitationPolicy.CheckScope(AiStepType.LawsuitRequests, raw, "عن درجتي التقاضي").Should().Be(raw);
        var corrected = CitationPolicy.CheckScope(AiStepType.LawsuitRequests, raw.Replace("المصروفات", "أتعاب المحاماة"), "صحيفة دعوى ابتدائية");
        using var json = JsonDocument.Parse(corrected);
        json.RootElement.GetProperty("items")[0].GetString().Should().Be("أتعاب المحاماة");
    }

    [Fact]
    public void Assembly_output_has_one_nonempty_document_field()
    {
        var output = policy.Apply("""{"fullAppealText":null,"full_appeal_text":"نص الصحيفة"}""", AiStepType.AppealBriefAssembly);
        using var json = JsonDocument.Parse(output);
        json.RootElement.GetProperty("fullAppealText").GetString().Should().Be("نص الصحيفة");
        json.RootElement.TryGetProperty("full_appeal_text", out _).Should().BeFalse();
        var act = () => policy.Apply("""{"document_text":"نص","documentText":"نص آخر"}""", AiStepType.ExecRequestAssembly);
        act.Should().Throw<InvalidDataException>();
    }

    [Theory]
    [InlineData("Article No. 456")]
    [InlineData("Appeal 345")]
    [InlineData("الطعن رقم ٢٤٣ لسنة ٣١")]
    [InlineData("عملاً بالمادة (١٤٨)")]
    [InlineData("حكم النقض في الطعن <i>رقم</i> 13")]
    [InlineData("الطعن ر&#1602;م 13")]
    [InlineData("طبقا للقانون رقم 99")]
    [InlineData("قالت [[Q1000]]")]
    [InlineData("[[Q828]")]
    [InlineData("&#91;&#91;Q828&#93;&#93;")]
    [InlineData("المـادَّة ٢٥")]
    [InlineData("<b title='[[Q828]]'>تعليق</b>")]
    public void Free_or_unknown_authorities_cannot_enter_the_draft(string span)
    {
        var act = () => policy.Apply(JsonSerializer.Serialize(new { paragraphs = new[] { span } }), AiStepType.DefenseMemoDraft);
        act.Should().Throw<InvalidDataException>();
    }

    [Fact]
    public void Model_cannot_substitute_another_year_or_body()
    {
        var input = """{"memorandum":{"cassation_precedents_full":[{"source_id":"Q828","judicial_year":"55","full_text":"عبارة مخالفة"}]}}""";
        var output = policy.Apply(input, AiStepType.AnalysisDefense);
        var item = JsonDocument.Parse(output).RootElement.GetProperty("memorandum").GetProperty("cassation_precedents_full")[0];
        item.GetProperty("full_text").GetString().Should().Be(Source.Body);
        item.GetProperty("judicial_year").GetString().Should().Be("28");
        item.GetProperty("session_date").GetString().Should().Be("1963-03-14");
    }

    [Theory]
    [InlineData("reasons")]
    [InlineData("official")]
    [InlineData("book")]
    public void Unchecked_rulings_are_usable_but_never_shown_as_literal_quotes(string level)
    {
        var source = Source with { Level = level, Note = "ملخص منشور" };
        var local = new CitationPolicy(new("مدني", [], [source], []));
        var text = JsonDocument.Parse(local.Apply("""{"text":"[[Q828]]"}""", AiStepType.AnalysisDefense))
            .RootElement.GetProperty("text").GetString();
        text.Should().Contain(source.Body).And.Contain("مفاد منشور").And.Contain("يراجع على أصل الحكم").And.NotContain("«");
        var item = JsonDocument.Parse(local.Apply("""{"cassation_precedents_full":[{"source_id":"Q828"}]}""", AiStepType.AnalysisDefense))
            .RootElement.GetProperty("cassation_precedents_full")[0];
        item.GetProperty("full_text").GetString().Should().StartWith("مفاد منشور").And.Contain(source.Body);
        item.GetProperty("appeal_number").GetString().Should().Be("243");
    }

    [Theory]
    [InlineData("المحكمة الدستورية العليا", "دستورية", "القضية رقم 243 لسنة 28 ق دستورية")]
    [InlineData("المحكمة الإدارية العليا", "", "الطعن رقم 243 لسنة 28 ق")]
    public void Rulings_of_other_courts_are_never_labelled_cassation(string court, string branch, string reference)
    {
        var source = Source with { Court = court, Branch = branch, Title = "نص الحكم المنشور" };
        var local = new CitationPolicy(new("إداري", [], [source], []));
        JsonElement Run(string raw, AiStepType step) => JsonDocument.Parse(local.Apply(raw, step)).RootElement;
        source.Reference.Should().StartWith(court).And.Contain(reference).And.NotContain("نقض");
        Run("""{"cassation_rulings":[{"source_id":"Q828"}]}""", AiStepType.LawsuitLegalBasis)
            .GetProperty("cassation_rulings")[0].GetProperty("court").GetString().Should().Be(court);
        Run("""{"cassation_precedents_full":[{"source_id":"Q828"}]}""", AiStepType.AnalysisDefense)
            .GetProperty("cassation_precedents_full")[0].GetProperty("full_text").GetString().Should().StartWith(court);
        Run(JsonSerializer.Serialize(new { text = $"وهو ما استقر عليه قضاء {court} [[Q828]]" }), AiStepType.AnalysisDefense)
            .GetProperty("text").GetString().Should().Contain(source.Reference);
        foreach (var wrong in new[] { "استقر قضاء محكمة النقض [[Q828]]", $"قضت {court} بذلك" })
        {
            var act = () => Run(JsonSerializer.Serialize(new { text = wrong }), AiStepType.AnalysisDefense);
            act.Should().Throw<InvalidDataException>();
        }
    }

    [Fact]
    public void Checked_quote_level_keeps_the_literal_form()
    {
        var local = new CitationPolicy(new("مدني", [], [Source with { Level = "quote" }], []));
        JsonDocument.Parse(local.Apply("""{"text":"[[Q828]]"}""", AiStepType.AnalysisDefense))
            .RootElement.GetProperty("text").GetString().Should().Contain($"«{Source.Body}»");
    }

    [Theory]
    [InlineData("""{"legal_texts":[{"source_id":"Q828"}]}""")]
    [InlineData("""{"cassation_rulings":[{"appeal_number":"243","judicial_year":"28"}]}""")]
    [InlineData("""{"legal_texts":[],"cassation_rulings":[]}""")]
    public void Wrong_kind_missing_provenance_and_empty_claim_steps_are_rejected(string raw)
    {
        var act = () => policy.Apply(raw, AiStepType.LawsuitLegalBasis);
        act.Should().Throw<InvalidDataException>();
    }

    [Fact]
    public void Source_warnings_are_separate_from_fact_decisions_and_origin_is_server_owned()
    {
        var json = WorkflowReview.AttachEvidence("""{"summary":"ملخص","findings":[],"sources":[{"label":"خاطئ","link":"javascript:bad"}],"legalNotes":["تأكد من الصفة"]}""", Packet);
        var result = WorkflowReview.Read(WorkflowReview.Validate(json, "وقائع"));
        result.Sources!.Single().Link.Should().Be(Source.Link);
        result.LegalNotes.Should().Contain(["تأكد من الصفة", "نسخة المادة غير معلومة"]);
        WorkflowReview.Questions(result).Should().BeEmpty();
    }

    [Fact]
    public void Absence_from_search_does_not_assert_absence_from_law()
    {
        var raw = """{"legal_texts_unavailable_reason":"لا يوجد نص قانوني","legal_texts_full":[]}""";
        var output = policy.Apply(raw, AiStepType.AnalysisDefense);
        JsonDocument.Parse(output).RootElement.GetProperty("legal_texts_unavailable_reason")
            .GetString().Should().Contain("النسخ المتاحة").And.NotContain("لا يوجد");
    }

    [Fact]
    public void Review_resolves_source_ids_without_losing_material_questions()
    {
        var raw = """
            {"summary":"راجع [[Q828]]","findings":[
              {"quote":"النص","question":"هل يمكن استبدال النص المذكور بالرمز المعتمد؟","reason":"تعليمات الصياغة"},
              {"quote":"رفض الطلب","question":"ما سبب الرفض؟","reason":"راجع [[Q828]]"},
              {"quote":"النص","question":"هل تم الاستناد إلى [[Q828]] كمرجع قضائي؟","reason":"تحقق من [[Q828]]"}
            ]}
            """;
        var result = WorkflowReview.Read(WorkflowReview.AttachEvidence(raw, Packet));
        result.Findings.Should().ContainSingle().Which.Reason.Should().Contain(Source.Reference);
        result.Summary.Should().NotContain("[[");
        result.LegalNotes.Should().Contain(x => x.Contains(Source.Reference));
    }

    [Theory]
    [InlineData("تاريخ الجلسة 2025-01-01")]
    [InlineData("تاريخ تطبيق القانون المعتمد: 2024-02-30")]
    [InlineData("تاريخ تطبيق القانون المعتمد: 2024-01-01 تاريخ تطبيق القانون المعتمد: 2023-01-01")]
    public void Dates_are_never_guessed(string text) => GroundedProvider.EffectiveDate(text).Should().BeNull();

    [Fact]
    public async Task Rejected_generation_is_retried_once_with_combined_token_usage()
    {
        var reader = new Mock<ILegalKnowledge>();
        reader.Setup(x => x.RetrieveAsync(AiStepType.AnalysisDefense, "واقعة", null, default)).ReturnsAsync(Packet);
        var model = new Mock<IAIProvider>();
        model.SetupSequence(x => x.SendChatCompletionAsync(It.Is<string>(s => s.Contains("Q828")), "واقعة",
            It.Is<AIRequestOptions>(o => o.Grounded), default))
            .ReturnsAsync(Result<AIResponse>.Success(new AIResponse("""{"text":"الطعن رقم 33"}""", new(1, 4, 5))))
            .ReturnsAsync(Result<AIResponse>.Success(new AIResponse("""{"text":"[[Q828]]"}""", new(2, 3, 5))));
        var answer = await new GroundedProvider(model.Object, reader.Object).SendChatCompletionAsync(
            "مهمة", "واقعة", new() { StepType = AiStepType.AnalysisDefense }, default);
        answer.Data!.Usage!.TotalTokens.Should().Be(10);
        JsonDocument.Parse(answer.Data.Content).RootElement.GetProperty("text").GetString().Should().Contain(Source.Body);
    }

    [Theory]
    [InlineData(AiStepType.FinalRequirements)]
    [InlineData(AiStepType.LawsuitParties)]
    [InlineData(AiStepType.AppealBriefAssembly)]
    public async Task Steps_that_do_not_state_the_law_leave_the_library_alone(AiStepType step)
    {
        // A strict mock fails on any retrieval.
        var reader = new Mock<ILegalKnowledge>(MockBehavior.Strict);
        var model = new Mock<IAIProvider>();
        model.SetupSequence(x => x.SendChatCompletionAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<AIRequestOptions>(), default))
            .ReturnsAsync(Result<AIResponse>.Success(new AIResponse("""{"fullAppealText":"عملاً بالمادة 999 من القانون المدني."}""", null)))
            .ReturnsAsync(Result<AIResponse>.Success(new AIResponse("""{"fullAppealText":"عملاً بالمادة 466 من القانون المدني."}""", null)));
        var answer = await new GroundedProvider(model.Object, reader.Object).SendChatCompletionAsync(
            "مهمة", "السند المعتمد: المادة 466 من القانون المدني", new() { StepType = step }, default);
        // The invented article is refused. The one already in the case is kept.
        JsonDocument.Parse(answer.Data!.Content).RootElement.GetProperty("fullAppealText").GetString().Should().Contain("466");
        model.Verify(x => x.SendChatCompletionAsync(It.Is<string>(s => !s.Contains("sources")), It.IsAny<string>(),
            It.IsAny<AIRequestOptions>(), default), Times.Exactly(2));
    }

    [Fact]
    public void Every_route_consults_the_library_before_its_document_is_assembled()
    {
        foreach (var route in new[] { "smart-analysis", "statement-of-claims", "appeal-brief", "admin-complaint", "ruling-analysis", "legal-warning", "exec-request" })
        {
            var steps = PipelineRegistry.Get(route)!.Steps.Select(s => s.StepType).ToArray();
            steps.Should().Contain(s => GroundedProvider.NeedsLibrary(s), route);
            steps.Should().Contain(s => !GroundedProvider.NeedsLibrary(s), route);
        }
        GroundedProvider.NeedsLibrary(AiStepType.WorkflowReview).Should().BeTrue();
    }
}
