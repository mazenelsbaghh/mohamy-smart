using System.Text.Json;
using FluentAssertions;
using Lawyer.Application.Dtos.Case;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Models;
using Xunit;

namespace Lawyer.Tests.Services;

public class WorkflowReviewTests
{
    [Fact]
    public void Questions_do_not_introduce_disputed_metadata_or_repeat_the_stay_question()
    {
        var c = new Case { ClientName = "الأفق", ApponentName = "خصم تجريبي", Number = "19" };
        var data = new ClarifyFactsResponseDto { Questions = [
            new() { QuestionText = "هل صدر قرار بوقف تنفيذ الحكم؟" },
            new() { QuestionText = "هل أُعلن خصم تجريبي؟", SuggestedOptions = ["نعم", "نعم", "لا أعلم"] },
            new() { QuestionText = "هل أُعلن خصم تجريبي؟" }
        ] };
        ReviewedFacts.Prepare(data, c, "توجد إشكالات معلقة", "exec-request");
        data.Questions.Should().HaveCount(5);
        data.Questions.Last().SuggestedOptions.Should().Equal("نعم", "غير معلوم");
        data.Questions.Last().QuestionText.Should().NotContain("خصم تجريبي");
        data.Questions.Count(x => x.Field == ReviewedFacts.Stay).Should().Be(1);
    }

    [Fact]
    public void Corrected_names_and_unknown_number_override_metadata_in_only_this_version()
    {
        var text = "صفة متنازع عليها\n" + ReviewedFacts.Note + "\nاسم الموكل المعتمد: شركة الأفق\nرقم القضية المعتمد: غير معلوم";
        ReviewedFacts.Value(text, ReviewedFacts.Client, "المسجل").Should().Be("شركة الأفق");
        ReviewedFacts.CaseNumber(text,"500").Should().BeNull();
        ReviewedFacts.CaseNumber("الملف 1500","500").Should().BeNull();
        ReviewedFacts.CaseNumber("قضية ٥٠٠","500").Should().Be("500");
    }

    [Fact]
    public void Review_must_cover_exact_selection_and_all_answers()
    {
        var c = new Case { ClientName = "أحمد", ApponentName = "محمود", Facts = "بين أحمد ومحمود" };
        var selection = new WorkflowSelection([c.Facts, ReviewedFacts.Note + "\nما تاريخ التسليم؟ — إجابة المحامي: غير معلوم"],
            Review: JsonSerializer.Serialize(new { done = true, skipped = false, reviewedFacts = new[]{c.Facts},
                questions = new[]{new {questionText = "ما تاريخ التسليم؟"}},
                answers = new Dictionary<string,object>{{"0",new {selected = "غير معلوم"}}} }));
        ReviewedFacts.Valid(selection,c,"legal-warning").Should().BeTrue();
        ReviewedFacts.Valid(selection with { SelectedFacts = [c.Facts] },c,"legal-warning").Should().BeFalse();
        ReviewedFacts.Valid(selection with { Review = "{}" },c,"legal-warning").Should().BeFalse();
        c.Facts = "وقائع جديدة";
        ReviewedFacts.Valid(selection,c,"legal-warning").Should().BeFalse();
    }

    [Fact]
    public void Missing_review_is_not_a_billable_success_and_wrong_branch_requires_an_answer()
    {
        var invalid = () => WorkflowReview.Validate("{}", "مسودة");
        invalid.Should().Throw<JsonException>();
        var report = WorkflowReview.Validate("""{"summary":"نتيجة","findings":[]}""", "الإجراءات الجنائية", "نزاع مدني");
        JsonSerializer.Deserialize<ReviewReport>(report, Lawyer.Application.Common.JsonOptions.Deserialize)!.Findings.Single().Citation.Should().BeFalse();
    }

    [Fact]
    public void Blank_form_dates_are_separate_from_factual_dates()
    {
        var text = ReviewedFacts.CleanDocument("الموافق    /    / ٢٠٢٧ مقرها بـ لم يُحدَّد في الملف، البيع في ١ يناير ٢٠٢٦. المادة المادة 1");
        text.Should().NotContain("٢٠٢٧").And.NotContain("الملف").And.NotContain("المادة المادة").And.Contain("١ يناير ٢٠٢٦");
    }
}
