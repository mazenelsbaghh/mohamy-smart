using FluentAssertions;
using Lawyer.Application.Dtos.PreparingStatementOfClaims;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Models;
using Xunit;

namespace Lawyer.Tests.Services;

public class WorkflowExecutionTests
{
    [Theory]
    [InlineData(ExecutionState.Running, "pause", ExecutionState.Paused)]
    [InlineData(ExecutionState.WaitingForPoints, "pause", ExecutionState.Paused)]
    [InlineData(ExecutionState.Paused, "resume", ExecutionState.Running)]
    [InlineData(ExecutionState.Failed, "resume", ExecutionState.Running)]
    [InlineData(ExecutionState.Paused, "cancel", ExecutionState.Cancelled)]
    [InlineData(ExecutionState.Cancelled, "resume", ExecutionState.Cancelled)]
    [InlineData(ExecutionState.Completed, "resume", ExecutionState.Completed)]
    public void Control_preserves_inflight_reservation_and_cannot_restart_terminal_runs(
        ExecutionState before, string action, ExecutionState after)
    {
        var job = Guid.NewGuid();
        var run = new WorkflowExecution { State = before, JobId = job, Step = 3, Points = 2 };
        run.Control(action).Should().Be(before != after);
        (run.State, run.JobId, run.Step, run.Points).Should().Be((after, job, 3, 2));
    }

    [Fact]
    public void Excluded_defenses_are_never_queued_or_added_to_requests()
    {
        var selected = Guid.NewGuid();
        var excluded = Guid.NewGuid();
        var defenses = new CaseDefensesResultDto
        {
            DefensesFormal = [new() { Id = excluded }],
            DefensesEvidentiary = [new() { Id = selected, DefenseTitle = "دفع مختار" }]
        };
        var selection = new WorkflowSelection(["واقعة"], [excluded]);
        var item = WorkflowPlan.Selected(defenses, selection).Should().ContainSingle().Which;
        item.Id.Should().Be(selected);
        item.Type.Should().Be("Evidentiary");
    }

    [Fact]
    public void Assembly_requires_party_review_on_mismatch_and_encodes_untrusted_text_after_confirmation()
    {
        var claim = new StatementOfClaimsSummaryDto
        {
            Step1Output = new() { CaseSubType = "مطالبة" },
            Step2Output = new() { Parties = [new() { Name = "الطرف الأول", Role = "مدعي" },
                new() { Name = "شركة ب", Role = "مدعى عليه" }] },
            Step3Output = new() { SubjectFullText = "<script>test</script>" },
            Step5Output = new(),
            Step6Output = new() { PrincipalRequests = [new() { RequestText = "طلب تجريبي" }] }
        };
        const string facts = "شركة أ ضد شركة ب";
        ClaimDraft.Build(claim, facts).Should().BeNull();
        claim.Step2Output.Parties[0].Name = "شركة أ";
        ClaimDraft.Build(claim, facts).Should().Contain("طلب تجريبي").And.Contain("&lt;script&gt;").And.NotContain("<script>");
    }
}
