using Lawyer.Application.Common;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Xunit;

namespace Lawyer.Tests.Services;

public class WorkflowEvidenceTests
{
    [Theory]
    [InlineData("""{"selectedFacts":["مقبولة"],"facts":"ZX913","caseFacts":"ZX913"}""")]
    [InlineData("""{"selectedFacts":[],"facts":"ZX913"}""")]
    public void ExcludedFactsStayOutOfThePrompt(string input)
    {
        var (facts, extra) = AnalysisHelpers.ReadWorkflowInput(input);
        var context = AnalysisHelpers.BuildCaseContext(new Case { Facts = "ZX913", Description = "ZX913", LegalClaims = "ZX913" }, null, facts);
        Assert.DoesNotContain("ZX913", context + extra);
    }

    [Fact]
    public void NoVenueObjectionFromMissingAddressOrAQuestion()
    {
        Assert.True(AnalysisHelpers.UnsupportedVenue("الدفع بعدم الاختصاص المحلي", "بيع معدات\nهل يقع مقر المدعى عليه في القاهرة؟ — إجابة المحامي: لا أعرف"));
        Assert.True(AnalysisHelpers.UnsupportedVenue("عدم اختصاص المحكمة محلياً", "بيع معدات"));
        Assert.False(AnalysisHelpers.UnsupportedVenue("الدفع بعدم الاختصاص المحلي", "مقر المدعى عليه خارج دائرة المحكمة"));
        Assert.False(AnalysisHelpers.UnsupportedVenue("ندب خبير", "بيع معدات"));
    }

    [Fact]
    public void KeepsCompanyNameWithoutIndividualTitle()
    {
        Assert.Equal("طلب شركة الأفق", AnalysisHelpers.NormalizeCompanySalutation("طلب السيد/ شركة الأفق"));
        Assert.Equal("السيد/ أحمد", AnalysisHelpers.NormalizeCompanySalutation("السيد/ أحمد"));
    }

    [Fact]
    public void RejectsUnsupportedParty() =>
        Assert.Throws<SchemaValidationException>(() => WorkflowEvidence.Check(AiStepType.AppealBriefJudgmentData,
            """{"judgment_data":{"parties":"النيابة العامة"}}""", "نزاع مدني بين شركتين"));

    [Fact]
    public void PreservesDateInFactsButNotInventedDateline()
    {
        var result = WorkflowEvidence.Check(AiStepType.AdminComplaintAssembly,
            """{"documentText":"تاريخ التحرير: ١٥ نوفمبر ٢٠٢٦\nاستلم إيصال 202 يوم 9 مارس"}""", "");
        Assert.DoesNotContain("٢٠٢٦", result);
        Assert.Contains("202", result);
    }

    [Fact]
    public void MissingEnforcementObjectionStopsAssembly() =>
        Assert.Throws<SchemaValidationException>(() => WorkflowEvidence.Check(AiStepType.ExecRequestAssembly,
            """{"documentText":"طلب التنفيذ"}""", "توجد إشكالات معلقة في التنفيذ"));
}
