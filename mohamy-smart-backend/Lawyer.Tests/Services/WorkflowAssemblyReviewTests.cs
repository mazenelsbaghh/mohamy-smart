using System.Text.Json;
using FluentAssertions;
using Lawyer.Application.Common;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Xunit;
using Lawyer.Application.Dtos.PreparingStatementOfClaims;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.IServices;
using Lawyer.Core.Exceptions;
using Moq;
using Lawyer.Controllers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace Lawyer.Tests.Services;

public class WorkflowAssemblyReviewTests
{
    [Theory]
    [InlineData("appeal-brief")]
    [InlineData("admin-complaint")]
    [InlineData("legal-warning")]
    [InlineData("ruling-analysis")]
    [InlineData("exec-request")]
    public async Task Review_precedes_assembly_and_answers_reach_the_final_prompt_once(string route)
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        WorkflowBase version = route switch
        {
            "appeal-brief" => new AppealWorkflow(),
            "admin-complaint" => new AdminComplaintWorkflow(),
            "legal-warning" => new LegalWarningWorkflow(),
            "ruling-analysis" => new RulingAnalysisWorkflow(),
            _ => new ExecRequestWorkflow()
        };
        version.CaseId = Guid.NewGuid();
        version.RunId = Guid.NewGuid().ToString();
        for (var i = 1; i < version.TotalSteps; i++)
            version.SetStepOutput(i, """{"text":"طلب تعويض"}""");
        version.LastCompletedStep = version.TotalSteps - 1;
        db.Add(version);
        await db.SaveChangesAsync();
        var plan = new WorkflowPlan(db, null!, null!);
        var run = new WorkflowExecution
        {
            CaseId = version.CaseId, Workflow = route, WorkflowId = version.Id, RunId = version.RunId,
            SelectionJson = JsonSerializer.Serialize(new WorkflowSelection(["الوقائع المختارة"])),
            State = ExecutionState.Running
        };
        var check = await plan.NextAsync(run, default);
        check!.StepType.Should().Be(AiStepType.WorkflowReview);
        run.Step.Should().Be(WorkflowReview.BeforeAssembly);
        var input = JsonSerializer.Deserialize<ReviewInput>(check.InputJson!, Lawyer.Application.Common.JsonOptions.Deserialize)!;
        input.Draft.Should().Contain("طلب تعويض");
        input.Facts.Should().Be("الوقائع المختارة");
        WorkflowRunner.AcceptReview(run, """{"summary":"ملخص","findings":[{"quote":"طلب تعويض","question":"ما الطلب؟","reason":"مختلف"}]}""");
        run.State.Should().Be(ExecutionState.Review);
        run.FinishedAt.Should().BeNull();
        (await plan.NextAsync(run, default)).Should().BeNull();
        run.Decisions = JsonSerializer.Serialize(new[] { new ReviewResolution("replace", "طلب تسليم") });
        run.Transition(ExecutionState.Running);
        var final = await plan.NextAsync(run, default);
        final!.StepType.Should().Be(WorkflowPlan.Definition(route)!.Steps.Last().StepType);
        final.StepNumber.Should().Be(version.TotalSteps);
        var prompt = AnalysisHelpers.ReadWorkflowInput(final.InputJson);
        prompt.Facts.Should().Be("الوقائع المختارة");
        prompt.Additional.Should().Contain("طلب تسليم").And.Contain("طلب تعويض");
        version.SetStepOutput(version.TotalSteps, """{"draft":"تم"}""");
        (await plan.NextAsync(run, default)).Should().BeNull();
    }

    [Fact]
    public void References_never_create_a_question_or_hold_up_assembly()
    {
        const string text = "المادة ٣٩٨ وأحكام محكمة النقض";
        WorkflowReview.Read(WorkflowReview.Validate("""{"summary":"سليم","findings":[]}""", text)).Findings.Should().BeEmpty();
        var result = WorkflowReview.Validate("""
            {"summary":"ملخص","findings":[
                {"quote":"المواد وأحكام النقض الواردة في المستند","question":"هل طابقت الاستشهادات مع مصادرها الأصلية؟","reason":"مراجعة المصدر"},
                {"quote":"المادة ٣٩٨","question":"هل رقم المادة صحيح؟","reason":"رقم المادة"},
                {"quote":"حكم","question":"هل تأكدت؟","reason":"مرجع","citation":true}]}
            """, text);
        var run = new WorkflowExecution { Step = WorkflowReview.BeforeAssembly, State = ExecutionState.Running };
        WorkflowRunner.AcceptReview(run, result);
        run.State.Should().Be(ExecutionState.Running);
        run.Decisions.Should().Be("[]");
        run.FinishedAt.Should().BeNull();
        WorkflowReview.AssemblyNotes(run).Should().BeNull();
    }

    [Fact]
    public async Task Claim_edits_are_encoded_once_and_do_not_change_the_legal_basis()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var run = NewRun(WorkflowPlan.Statement);
        var summary = new StatementOfClaimsSummaryDto
        {
            Step1Output = new() { CaseSubType = "مطالبة" },
            Step2Output = new() { Parties = [new() { Name = "أحمد", Role = "مدعي" }, new() { Name = "علي", Role = "مدعى عليه" }] },
            Step3Output = new() { SubjectFullText = "المبلغ الأول والمبلغ الثاني" },
            Step5Output = new() { LegalTexts = [new() { ArticleText = "اقتباس المبلغ الأول" }] },
            Step6Output = new() { PrincipalRequests = [new() { RequestText = "طلب التسليم" }] }
        };
        var claims = new Mock<IPreparingStatementOfClaimsService>();
        claims.Setup(x => x.GetSummaryByCaseIdAsync(run.CaseId, run.UserId.ToString(), default))
            .ReturnsAsync(new Result<StatementOfClaimsSummaryDto> { Data = summary });
        var plan = new WorkflowPlan(db, null!, claims.Object);
        var check = await plan.NextAsync(run, default);
        check!.StepType.Should().Be(AiStepType.WorkflowReview);
        JsonSerializer.Deserialize<ReviewInput>(check.InputJson!, Lawyer.Application.Common.JsonOptions.Deserialize)!
            .Draft.Should().Contain("طلب التسليم").And.NotContain("اقتباس");
        db.AiJobs.Local.Should().BeEmpty();
        WorkflowRunner.AcceptReview(run, """
            {"summary":"ملخص","findings":[{"quote":"المبلغ الأول","question":"الأول","reason":"١"},{"quote":"والمبلغ الثاني","question":"الثاني","reason":"٢"}]}
            """);
        run.Decisions = JsonSerializer.Serialize(new[] { new ReviewResolution("replace", "<والمبلغ الثاني>"), new ReviewResolution("omit", null) });
        run.Transition(ExecutionState.Running);
        (await plan.NextAsync(run, default)).Should().BeNull();
        var job = db.AiJobs.Local.Single();
        job.StepType.Should().Be(AiStepType.StatementOfClaimsDraft);
        job.PointCost.Should().Be(0);
        JsonDocument.Parse(job.ResultJson!).RootElement.GetProperty("draftHtml").GetString()
            .Should().Contain("&lt;والمبلغ الثاني&gt;").And.Contain("اقتباس المبلغ الأول");
    }

    [Fact]
    public async Task Memo_skips_reference_checks_but_preserves_sources_for_assembly()
    {
        var run = NewRun(WorkflowPlan.Defense);
        var id = Guid.NewGuid();
        var analysis = new AnalyzeDefenseResponseDto
        {
            Memorandum = new() { FactualBasis = "طلب التسليم", LegalTextsFull = [new() { FullText = "اقتباس" }] }
        };
        var summary = new CaseSmartAnalysisSummaryDto
        {
            FactAnalysis = new(), Defenses = new() { DefensesFormal = [new() { Id = id, DefenseTitle = "دفع" }] },
            DefenseAnalyses = [new() { DefenseId = id, ExplanationJson = JsonSerializer.Serialize(analysis, Lawyer.Application.Common.JsonOptions.Serialize) }],
            FinalRequirements = new() { FinalPrayers = [new() { RequestText = "طلب نهائي" }] }
        };
        var memo = new Mock<ICaseSummaryService>();
        memo.Setup(x => x.GetCaseSmartAnalysisSummaryAsync(run.CaseId, run.UserId.ToString(), default))
            .ReturnsAsync(new Result<CaseSmartAnalysisSummaryDto> { Data = summary });
        var plan = new WorkflowPlan(null!, memo.Object, null!);
        var check = await plan.NextAsync(run, default);
        check!.StepType.Should().Be(AiStepType.WorkflowReview);
        JsonSerializer.Deserialize<ReviewInput>(check.InputJson!, Lawyer.Application.Common.JsonOptions.Deserialize)!
            .Draft.Should().Contain("طلب التسليم").And.NotContain("اقتباس");
        WorkflowRunner.AcceptReview(run, """{"summary":"سليم","findings":[]}""");
        var final = await plan.NextAsync(run, default);
        final!.StepType.Should().Be(AiStepType.DefenseMemoDraft);
        AnalysisHelpers.PromptOutput(final.InputJson).Should().Contain("اقتباس");
    }

    [Fact]
    public async Task Decisions_resume_new_runs_and_legacy_corrections_keep_their_positions()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var run = NewRun("appeal-brief");
        run.RunId = "v1";
        run.Case.Id = run.CaseId;
        run.UserId = Guid.NewGuid();
        run.Case.Lawyer = new() { ApplicationUserId = run.UserId };
        run.Step = WorkflowReview.BeforeAssembly;
        run.State = ExecutionState.Review;
        const string json = """
            {"summary":"ملخص","findings":[
              {"quote":"الأول","question":"هل تم السداد؟","reason":"مختلف"},
              {"quote":"مرجع","question":"هل تحققت؟","reason":"مصدر","citation":true},
              {"quote":"الثاني","question":"متى؟","reason":"تعارض"}]}
            """;
        run.Report = json;
        db.WorkflowExecutions.Add(run);
        await db.SaveChangesAsync();
        var controller = new WorkflowExecutionsController(db, new WorkflowPlan(db, null!, null!), null!)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, run.UserId.ToString())]))
            }}
        };
        async Task<JsonElement> Get()
        {
            var result = (OkObjectResult)await controller.Get(run.CaseId, run.Workflow, run.RunId, default);
            return JsonSerializer.SerializeToElement(result.Value, Lawyer.Application.Common.JsonOptions.Serialize).GetProperty("data");
        }
        (await Get()).GetProperty("report").GetProperty("findings").GetArrayLength().Should().Be(2);
        (await controller.Decide(run.Id, [new("confirm", null)], default)).Should().BeOfType<BadRequestResult>();
        (await controller.Decide(run.Id, [new("confirm", null), new("replace", "تصحيح")], default)).Should().BeOfType<OkObjectResult>();
        run.State.Should().Be(ExecutionState.Running);
        (await Get()).GetProperty("report").ValueKind.Should().Be(JsonValueKind.Null);
        WorkflowReview.AssemblyNotes(run).Should().Contain("تصحيح").And.NotContain("مرجع");
        run.State = ExecutionState.Completed;
        run.Step = WorkflowReview.LegacyReview;
        run.Report = json;
        run.Decisions = JsonSerializer.Serialize(new ReviewResolution[] { new("confirm", null), new("omit", null), new("replace", "تصحيح") });
        await db.SaveChangesAsync();
        var old = await Get();
        old.GetProperty("decisions")[1].GetProperty("value").GetString().Should().Be("تصحيح");
        run.State = ExecutionState.Review;
        run.Report = """{"summary":"ملخص","findings":[{"quote":"مرجع","question":"هل تحققت؟","reason":"مصدر","citation":true}]}""";
        run.Decisions = null;
        await db.SaveChangesAsync();
        (await Get()).GetProperty("state").GetString().Should().Be("Completed");
    }

    static WorkflowExecution NewRun(string route) => new()
    {
        Case = new Case(), CaseId = Guid.NewGuid(), Workflow = route, State = ExecutionState.Running,
        SelectionJson = JsonSerializer.Serialize(new WorkflowSelection(["الوقائع المختارة"]))
    };
}
