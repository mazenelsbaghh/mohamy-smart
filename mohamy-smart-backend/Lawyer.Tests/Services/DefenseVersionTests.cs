using System.Net;
using System.Text.Json;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.IServices;
using Lawyer.Application.Services;
using Lawyer.Application.Services.SmartAnalysis;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Tests.Helpers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

namespace Lawyer.Tests.Services;

/// <summary>Paid outputs stay restorable, and a rebuilt step leaves nothing old after it.</summary>
public class DefenseVersionTests : IDisposable
{
    private const string FactsJson = """
        {"legal_facts_summary":["واقعة جديدة"],"opposing_parties_positions":[{"party_name":"س","relationship_to_client":"خصم","position_summary":"ينكر"}],
         "evidence_map":[{"source":"عقد","proves":"العلاقة"}],"legal_and_technical_review_points":["نقطة"]}
        """;
    private const string DefensesJson = """{"defensesFormal":[],"defensesSubstantive":[{"defenseTitle":"دفع جديد","basisFromCase":"سند","scope":"كلي","strength":"Strong"}],"defensesEvidentiary":[]}""";
    private const string PrayersJson = """{"finalPrayers":[{"requestLevel":"أصلي","requestText":"طلب جديد"}]}""";
    private readonly AiTestOffice _office = new();
    private readonly Guid _defenseId = Guid.NewGuid();

    public void Dispose() => _office.Dispose();

    private async Task SeedAsync(bool withFacts = true)
    {
        var db = _office.Open();
        if (withFacts)
            db.Add(new FactAnalysis
            {
                Id = Guid.NewGuid(), CaseId = _office.CaseId, LegalFactsSummaryJson = """["واقعة قديمة"]""",
                DefendantsPositionsJson = """[{"party_name":"خصم"}]""", EvidenceMapJson = "[]",
                LegalAndTechnicalReviewPointsJson = """["نقطة مراجعة"]""",
                PotentialLegalCharacterizationJson = """{"charge_description":"وصف التهمة"}"""
            });
        db.AddRange(
            new Defense { Id = _defenseId, CaseId = _office.CaseId, Type = DefenseType.Substantive, Strength = DefenseStrength.Strong,
                DefenseTitle = "دفع قديم", BasisFromCase = "سند", Scope = "كلي", AnalysisJson = """{"memorandum":{"introduction":"تحليل مدفوع"}}""" },
            new FinalPrayer { Id = Guid.NewGuid(), CaseId = _office.CaseId, Level = RequestLevel.Subsidiary, RequestText = "طلب قديم" },
            Done(AiStepType.GenerateDefenses, "{}"), Done(AiStepType.AnalysisDefense, "{}"), Done(AiStepType.FinalRequirements, "{}"),
            Done(AiStepType.DefenseMemoDraft, """{"memoHtml":"<p>مذكرة قديمة</p>"}"""));
        await db.SaveChangesAsync();
    }

    private AiJob Done(AiStepType step, string result) => new()
    {
        CaseId = _office.CaseId, StepType = step, Status = AiJobStatus.Completed, ChargeState = AiChargeState.Charged, ResultJson = result, CompletedAt = DateTime.UtcNow
    };

    private async Task<(List<AiStepType> Jobs, int Defenses, int Prayers, int Snapshots)> StateAsync()
    {
        var db = _office.Open();
        return (await db.AiJobs.Select(x => x.StepType).ToListAsync(), await db.Set<Defense>().CountAsync(),
            await db.FinalPrayers.CountAsync(), await db.WorkflowSnapshots.CountAsync());
    }

    private async Task ShouldBeRestorableAsync()
    {
        var saved = (await new WorkflowSnapshotService(AiTestOffice.Unit(_office.Open()), NullLogger<WorkflowSnapshotService>.Instance)
            .GetSnapshotsByCaseAsync(_office.CaseId, _office.UserId.ToString(), default)).Data!.Should().ContainSingle().Subject;
        saved.WorkflowType.Should().Be("defense-memo");
        saved.CurrentStep.Should().Be(5);
        var outputs = JsonDocument.Parse(saved.OutputsJson).RootElement;
        var facts = outputs.GetProperty("1");
        facts.GetProperty("legalFactsSummary")[0].GetString().Should().Be("واقعة قديمة");
        facts.GetProperty("legalAndTechnicalReviewPoints")[0].GetString().Should().Be("نقطة مراجعة");
        facts.GetProperty("potentialLegalCharacterization").GetProperty("charge_description").GetString().Should().Be("وصف التهمة");
        var defense = outputs.GetProperty("2").GetProperty("defensesSubstantive")[0];
        defense.GetProperty("id").GetString().Should().Be(_defenseId.ToString());
        defense.GetProperty("strength").GetString().Should().Be("Strong");
        outputs.GetProperty("3").GetProperty(_defenseId.ToString()).GetProperty("introduction").GetString().Should().Be("تحليل مدفوع");
        outputs.GetProperty("4").GetProperty("finalPrayers")[0].GetProperty("requestLevel").GetString().Should().Be("احتياطي");
        outputs.GetProperty("5").GetString().Should().Be("<p>مذكرة قديمة</p>");
    }

    private FactAnalysisService Facts(AppDbContext db) => new(AiTestOffice.Unit(db), NullLogger<FactAnalysisService>.Instance,
        _office.Providers.Object, _office.Access.Object, Mock.Of<IAiUsageTrackingService>(), AiTestOffice.Prompts());

    [Fact]
    public async Task Starting_over_saves_every_step_where_the_dashboard_looks_for_it()
    {
        await SeedAsync();

        (await _office.Defense(_office.Open()).AbandonAnalysisAsync(_office.CaseId, _office.UserId.ToString(), default)).Succeeded.Should().BeTrue();

        (await StateAsync()).Should().BeEquivalentTo((new List<AiStepType>(), 0, 0, 1));
        await ShouldBeRestorableAsync();
    }

    [Fact]
    public async Task New_facts_clear_every_later_step_after_saving_it()
    {
        await SeedAsync();
        _office.Answer(FactsJson);

        (await Facts(_office.Open()).AnalyzeCaseFactsAsync(new() { CaseId = _office.CaseId, CaseFacts = "وقائع" }, _office.UserId.ToString(), default))
            .Succeeded.Should().BeTrue();

        var (jobs, defenses, prayers, snapshots) = await StateAsync();
        (jobs.Count, defenses, prayers, snapshots).Should().Be((0, 0, 0, 1));
        await ShouldBeRestorableAsync();
    }

    [Fact]
    public async Task A_first_analysis_keeps_defenses_the_lawyer_already_added()
    {
        await SeedAsync(withFacts: false);
        _office.Answer(FactsJson);

        await Facts(_office.Open()).AnalyzeCaseFactsAsync(new() { CaseId = _office.CaseId, CaseFacts = "وقائع" }, _office.UserId.ToString(), default);

        (await StateAsync()).Defenses.Should().Be(1);
    }

    [Fact]
    public async Task A_failed_analysis_leaves_the_old_work_alone()
    {
        await SeedAsync();
        _office.Answer("""{"legal_facts_summary":["مقطوع""");

        (await Facts(_office.Open()).AnalyzeCaseFactsAsync(new() { CaseId = _office.CaseId, CaseFacts = "وقائع" }, _office.UserId.ToString(), default))
            .Succeeded.Should().BeFalse();

        var (jobs, defenses, prayers, snapshots) = await StateAsync();
        (jobs.Count, defenses, prayers, snapshots).Should().Be((4, 1, 1, 0));
    }

    [Fact]
    public async Task New_defenses_clear_requests_and_memo_after_saving_the_paid_analyses()
    {
        await SeedAsync();
        _office.Answer(DefensesJson);

        (await _office.Defense(_office.Open()).GenerateCaseDefensesAsync(new() { CaseId = _office.CaseId, CaseFacts = "وقائع", LegalAnalysis = new() },
            _office.UserId.ToString(), default)).Succeeded.Should().BeTrue();

        var (jobs, defenses, prayers, _) = await StateAsync();
        jobs.Should().Equal(AiStepType.GenerateDefenses);
        (defenses, prayers).Should().Be((1, 0));
        await ShouldBeRestorableAsync();
    }

    [Fact]
    public async Task New_requests_clear_only_the_memo_after_saving_it()
    {
        await SeedAsync();
        _office.Answer(PrayersJson);

        (await _office.Defense(_office.Open()).GenerateFinalRequirementsAsync(new() { CaseId = _office.CaseId }, _office.UserId.ToString(), default))
            .Succeeded.Should().BeTrue();

        var (jobs, defenses, prayers, _) = await StateAsync();
        jobs.Should().HaveCount(3).And.NotContain(AiStepType.DefenseMemoDraft);
        (defenses, prayers).Should().Be((1, 1));
        await ShouldBeRestorableAsync();
    }

    [Fact]
    public async Task An_analysis_of_a_deleted_defense_fails_so_its_point_returns()
    {
        await SeedAsync();
        _office.Provider.Setup(x => x.SendChatCompletionAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<Application.IServices.AI.AIRequestOptions>(), It.IsAny<CancellationToken>()))
            .Returns(async () =>
            {
                var other = _office.Open();
                other.Remove(await other.Set<Defense>().SingleAsync());
                await other.SaveChangesAsync();
                return AiTestOffice.Reply("""{"memorandum":{"introduction":"نص"}}""");
            });

        (await _office.Defense(_office.Open()).AnalyzeDefenseAsync(new() { DefenseId = _defenseId, CaseId = _office.CaseId }, _office.UserId.ToString(), default))
            .StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Old_server_versions_are_read_in_the_dashboard_shape()
    {
        var db = _office.Open();
        var legacy = JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["1"] = new[] { new { Id = Guid.NewGuid(), _office.CaseId, LegalFactsSummaryJson = """["واقعة قديمة"]""", DefendantsPositionsJson = "[]", EvidenceMapJson = "[]" } },
            ["2"] = new[] { new { Id = _defenseId, _office.CaseId, DefenseTitle = "دفع قديم", Type = DefenseType.Formal, BasisFromCase = "سند", Scope = "كلي",
                Strength = DefenseStrength.Strong, AnalysisJson = """{"memorandum":{"introduction":"تحليل مدفوع"}}""" } },
            ["3"] = new[] { new { Id = Guid.NewGuid(), _office.CaseId, RequestText = "طلب قديم", Level = RequestLevel.Primary, DisplayOrder = 0 } },
            ["4"] = new[] { new { Id = Guid.NewGuid(), StepType = "DefenseMemoDraft", ResultJson = """{"memoHtml":"<p>مذكرة قديمة</p>"}""" } }
        });
        db.WorkflowSnapshots.AddRange(
            Row("DefenseMemo", legacy, 4), Row("DefenseMemo", "not json", 2), Row("defense-memo", """{"5":"كما هي"}""", 5),
            Row("preparing-statement-of-claims", """{"1":{"CaseMainType":"مدني"},"7":{"draftHtml":"<p>صحيفة</p>"}}""", 7),
            Row("preparing-statement-of-claims", """{"1":{"caseMainType":"كما هي"},"7":"<p>محفوظة</p>"}""", 7));
        await db.SaveChangesAsync();

        var rows = (await new WorkflowSnapshotService(AiTestOffice.Unit(_office.Open()), NullLogger<WorkflowSnapshotService>.Instance)
            .GetSnapshotsByCaseAsync(_office.CaseId, _office.UserId.ToString(), default)).Data!.OrderBy(x => x.Id).ToList();

        rows.Take(3).Should().OnlyContain(x => x.WorkflowType == "defense-memo");
        rows[0].CurrentStep.Should().Be(5);
        var outputs = JsonDocument.Parse(rows[0].OutputsJson).RootElement;
        outputs.GetProperty("1").GetProperty("legalFactsSummary")[0].GetString().Should().Be("واقعة قديمة");
        outputs.GetProperty("2").GetProperty("defensesFormal")[0].GetProperty("defenseTitle").GetString().Should().Be("دفع قديم");
        outputs.GetProperty("3").GetProperty(_defenseId.ToString()).GetProperty("introduction").GetString().Should().Be("تحليل مدفوع");
        outputs.GetProperty("4").GetProperty("finalPrayers")[0].GetProperty("requestText").GetString().Should().Be("طلب قديم");
        outputs.GetProperty("5").GetString().Should().Be("<p>مذكرة قديمة</p>");
        rows[1].OutputsJson.Should().Be("not json");
        rows[2].OutputsJson.Should().Be("""{"5":"كما هي"}""");
        var claim = JsonDocument.Parse(rows[3].OutputsJson).RootElement;
        claim.GetProperty("1").GetProperty("caseMainType").GetString().Should().Be("مدني");
        claim.GetProperty("7").GetString().Should().Be("<p>صحيفة</p>");
        rows[4].OutputsJson.Should().Contain("<p>محفوظة</p>");

        WorkflowSnapshot Row(string type, string json, int step) => new()
        { CaseId = _office.CaseId, LawyerId = _office.LawyerId.ToString(), WorkflowType = type, OutputsJson = json, CurrentStep = step };
    }

    [Fact]
    public async Task Unreadable_answers_are_logged_without_their_text()
    {
        // JSON errors quote text that starts like a literal.
        const string secret = "not json بيانات الموكل السرية";
        await SeedAsync();
        _office.Answer(secret);
        var log = new LogLines<DefenseService>();
        var service = _office.Defense(_office.Open(), log);

        await service.GenerateCaseDefensesAsync(new() { CaseId = _office.CaseId, CaseFacts = "وقائع", LegalAnalysis = new() }, _office.UserId.ToString(), default);
        await service.AnalyzeDefenseAsync(new() { DefenseId = _defenseId, CaseId = _office.CaseId }, _office.UserId.ToString(), default);
        await service.GenerateFinalRequirementsAsync(new() { CaseId = _office.CaseId }, _office.UserId.ToString(), default);

        var text = string.Join("\n", log.Lines);
        text.Should().Contain($"(len={secret.Length})").And.NotContain(secret).And.NotContain("بيانات الموكل");
        PromptService.RedactForLog(secret).Should().StartWith("[SHA256:").And.EndWith($"(len={secret.Length})");
    }
}
