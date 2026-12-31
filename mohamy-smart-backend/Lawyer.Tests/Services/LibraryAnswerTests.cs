using FluentAssertions;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services.Knowledge;
using Lawyer.Application.Services.SmartAnalysis;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Moq;
using Xunit;

namespace Lawyer.Tests.Services;

public class LibraryAnswerTests
{
    private static readonly LegalSource Law = new("L12", "تشريع", "القانون المدني رقم 131 لسنة 1948", "https://example.org/law",
        "كل خطأ سبب ضررًا للغير يلزم من ارتكبه بالتعويض.", "163", Level: "article", Place: "laws/civil?item=163");
    private static readonly LegalSource Ruling = new("Q7", "نقض", "مكتب فني 31", "https://example.org/ruling", "ملخص القاعدة", "437", "49",
        "1982-05-30", "مدني", Level: "official", Note: "ملخص", Place: "rulings/9");
    private static readonly EvidencePacket Packet = new("مدني", [], [Law, Ruling], []);

    [Fact]
    public void Sources_are_numbered_in_the_order_they_are_used()
    {
        var (text, sources, unknown) = LibraryAnswer.Bind("حكم النقض [[Q7]] ثم المادة ١٦٣ [[L12]] ثم [[Q7]] و[[L99]] [4].", Packet, "سؤال");
        text.Should().Be("حكم النقض [1] ثم المادة ١٦٣ [2] ثم [1] و.");
        sources.Select(s => s.Place).Should().Equal("rulings/9", "laws/civil?item=163");
        sources[0].Basis.Should().Be("ملخص");
        unknown.Should().BeEmpty();
    }

    [Theory]
    [InlineData("طبقًا للمادة 178 من القانون المدني", 1)]
    [InlineData("وفق المادتين 163 و174", 1)]
    [InlineData("الطعن رقم 999 لسنة 60 ق", 1)]
    [InlineData("الطعن رقم 437 لسنة 49 ق والمادة (١٦٣)", 0)]
    [InlineData("المادة 55 التي ذكرتها", 0)]
    [InlineData("خلال 40 يومًا", 0)]
    public void References_outside_the_library_are_reported(string answer, int count) =>
        LibraryAnswer.Bind(answer, Packet, "ما معنى المادة ٥٥؟").Unknown.Should().HaveCount(count);

    [Fact]
    public void Quotation_marks_stay_only_around_stored_words()
    {
        LibraryAnswer.Bind("«كل خطأ سبب ضررا للغير يلزم من ارتكبه بالتعويض»", Packet, "").Text.Should().StartWith("«");
        LibraryAnswer.Bind("«كل خطأ يسبب ضررًا جسيمًا للغير يوجب التعويض»", Packet, "").Text.Should().NotContain("«");
    }

    [Theory]
    [InlineData("طبقًا للمادة 178 من القانون المدني", "طبقًا لأحكام القانون المدني")]
    [InlineData("وفقًا لنص المادة ٥٨٦ من القانون المدني", "وفقًا لأحكام القانون المدني")]
    [InlineData("تطبق المادة 178 من قانون العمل", "تطبق أحكام قانون العمل")]
    [InlineData("طبقًا للمادة 163 من القانون المدني", "طبقًا للمادة 163 من القانون المدني")]
    [InlineData("المادة 9 من هذا العقد", "المادة 9 من هذا العقد")]
    public void A_contract_never_keeps_an_article_number_from_nowhere(string text, string expected) =>
        LibraryAnswer.DropUnknownArticles(text, Packet, "").Should().Be(expected);

    [Fact]
    public async Task Chat_reads_the_library_and_asks_again_when_a_reference_is_made_up()
    {
        var model = new Mock<IAIProvider>();
        var knowledge = new Mock<ILegalKnowledge>();
        knowledge.Setup(k => k.RetrieveAsync(AiStepType.Chat, It.IsAny<string>(), null, It.IsAny<CancellationToken>())).ReturnsAsync(Packet);
        var replies = new Queue<string>(["المسؤولية التقصيرية\nالمادة 163 من القانون المدني", "المادة 178", "يلزم التعويض [[L12]]"]);
        model.Setup(m => m.SendChatCompletionAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<AIRequestOptions>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(() => Result<AIResponse>.Success(new AIResponse(replies.Dequeue(), new AIUsageMetadata(1, 1, 2))));

        var reply = await new GroundedProvider(model.Object, knowledge.Object).SendChatCompletionAsync("نظام", "اتخبطت بعربية",
            new() { StepType = AiStepType.Chat, OnlyLibrary = true }, default);

        reply.Data!.Content.Should().Be("يلزم التعويض [1]");
        reply.Data.Sources.Should().ContainSingle();
        reply.Data.Unverified.Should().BeEmpty();
        reply.Data.Usage!.TotalTokens.Should().Be(6);
        knowledge.Verify(k => k.RetrieveAsync(AiStepType.Chat, It.Is<string>(t => t.StartsWith("اتخبطت بعربية") && t.Contains("المادة 163")), null, It.IsAny<CancellationToken>()), Times.Once);
        model.Invocations.Skip(1).Should().OnlyContain(call => ((AIRequestOptions)call.Arguments[2]).Grounded && ((string)call.Arguments[1]).Contains(Law.Body));
    }

    [Fact]
    public void A_follow_up_is_searched_with_the_question_before_it()
    {
        var request = new ChatRequestDto { Message = "ولو العقد محدد المدة؟", History = [new() { Role = "user", Content = "مدة إخطار العامل" }, new() { Role = "assistant", Content = "رد" }] };
        SmartChatService.LibraryQuery(request).Should().Be("ولو العقد محدد المدة؟\nمدة إخطار العامل");
    }
}
