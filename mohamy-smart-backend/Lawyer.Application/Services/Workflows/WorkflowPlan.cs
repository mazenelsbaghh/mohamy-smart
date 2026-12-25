using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Lawyer.Application.Common.Interface;
using Lawyer.Application.Dtos.AiJobs;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.IServices;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Lawyer.Core.Models.Workflows;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Application.Services.Workflows;

public record WorkflowSelection(string[] SelectedFacts, Guid[]? ExcludedDefenses = null,
    Guid[]? ExcludedRequests = null, string? Review = null, bool Email = false)
{
    [System.Text.Json.Serialization.JsonIgnore]
    public string Text => string.Join("\n\n", SelectedFacts);
}

public class WorkflowPlan(IApplicationDbContext db, ICaseSummaryService memo, IPreparingStatementOfClaimsService claims, IConfiguration? config = null)
{
    private readonly bool reviewSources = config?.GetValue<bool>("LegalKnowledge:Enabled") == true;
    public const string Defense = "defense-memo", Statement = "preparing-statement-of-claims";
    public static PipelineDefinition? Definition(string workflow) => workflow switch
    {
        Defense => PipelineRegistry.Get("smart-analysis"),
        Statement => PipelineRegistry.Get("statement-of-claims"),
        "appeal-brief" or "admin-complaint" or "ruling-analysis" or "exec-request" or "legal-warning"
            => PipelineRegistry.Get(workflow),
        _ => null
    };

    public static async Task<bool> ArchiveAsync(Core.IRepositories.IUnitOfWork unit, Guid caseId, string route, CancellationToken ct)
    {
        var repository = unit.Repository<WorkflowExecution>();
        var row = await repository.FirstOrDefaultAsync(x => x.CaseId == caseId && x.Workflow == route && !x.Archived, ct);
        if (row == null) return true;
        if (row.JobId != null || row.ParallelJobId != null || row.State is ExecutionState.Running or ExecutionState.WaitingForPoints or ExecutionState.Paused)
            return false;
        row.Archived = true;
        await repository.Update(row);
        return true;
    }

    public static string? ForStep(AiStepType type) => PipelineRegistry.GetAll()
        .FirstOrDefault(p => p.Steps.Any(s => s.StepType == type))?.Id switch
        {
            "smart-analysis" => Defense,
            "statement-of-claims" => Statement,
            string name when Definition(name) != null => name,
            _ => null
        };

    public async Task<WorkflowBase?> FindVersionAsync(string workflow, Guid caseId, string runId, CancellationToken ct)
    {
        async Task<WorkflowBase?> Find<T>(DbSet<T> table) where T : WorkflowBase =>
            await table.Where(w => w.CaseId == caseId && w.Status != WorkflowStatus.Abandoned)
                .OrderByDescending(w => w.Status == WorkflowStatus.InProgress).ThenByDescending(w => w.UpdatedAt)
                .FirstOrDefaultAsync(ct) is { } w && w.RunId == runId ? w : null;

        return workflow switch
        {
            "appeal-brief" => await Find(db.AppealWorkflows),
            "admin-complaint" => await Find(db.AdminComplaintWorkflows),
            "ruling-analysis" => await Find(db.RulingAnalysisWorkflows),
            "exec-request" => await Find(db.ExecRequestWorkflows),
            "legal-warning" => await Find(db.LegalWarningWorkflows),
            _ => null
        };
    }

    // Always derive the next unit from persisted results, including work already done manually.
    public async Task<SubmitAiJobDto?> NextAsync(WorkflowExecution run, CancellationToken ct, string? skipDefense = null)
    {
        var selection = JsonSerializer.Deserialize<WorkflowSelection>(run.SelectionJson)!;
        if (run.Report != null && run.Decisions == null)
        {
            run.Transition(ExecutionState.Review, "أجب عن الملاحظات لاستكمال الصياغة.");
            return null;
        }
        var caseId = run.CaseId;
        var user = run.UserId.ToString();
        var plan = Definition(run.Workflow)!;
        var input = new { caseId, facts = selection.Text, selection.SelectedFacts };
        SubmitAiJobDto Job(int stage, object payload, Guid? defenseId = null)
        {
            var type = plan.Steps[stage - 1].StepType;
            run.Step = run.Workflow == Statement && stage >= 4 ? stage + 1 : stage;
            return new(type, JsonSerializer.Serialize(payload, Common.JsonOptions.Serialize),
                defenseId?.ToString() ?? run.RunId, defenseId != null ? null : run.Workflow == Defense ? "SmartAnalysis" : run.Workflow,
                defenseId != null ? null : run.Step, RequestId: Guid.NewGuid());
        }

        SubmitAiJobDto Review(string draft)
        {
            run.Step = WorkflowReview.BeforeAssembly;
            var payload = WorkflowReview.Input(run.Workflow, selection.Text, draft);
            return new(AiStepType.WorkflowReview, payload, run.Id.ToString(), null, null, RequestId: Guid.NewGuid());
        }

        if (run.Workflow == Defense)
        {
            var summary = (await memo.GetCaseSmartAnalysisSummaryAsync(caseId, user, ct)).Data
                ?? throw new InvalidOperationException("Memo summary unavailable");
            if (!string.IsNullOrWhiteSpace(summary.DefenseMemoDraft)) return null;
            var caseFacts = selection.Text;
            if (summary.FactAnalysis == null) return Job(1, new { caseId, caseFacts });
            if (summary.Defenses == null) return Job(2, new { caseId, caseFacts, legalAnalysis = summary.FactAnalysis });
            var defenses = Selected(summary.Defenses, selection).ToList();
            if (defenses.Count == 0)
            {
                run.Transition(ExecutionState.Review, "اختر دفعًا واحدًا على الأقل لإكمال المذكرة.");
                return null;
            }
            var analyzed = (summary.DefenseAnalyses ?? []).ToDictionary(x => x.DefenseId,
                x => JsonSerializer.Deserialize<AnalyzeDefenseResponseDto>(x.ExplanationJson!, Common.JsonOptions.Serialize)!.Memorandum);
            run.DefenseCount = defenses.Count;
            run.Analyzed = defenses.Count(d => analyzed.ContainsKey(d.Id!.Value));
            var next = defenses.FirstOrDefault(d => d.Id.ToString() != skipDefense && !analyzed.ContainsKey(d.Id!.Value));
            if (next != null)
                return Job(3, new { caseId, caseFacts, defenseId = next.Id, clientDefenseId = next.Id,
                    next.DefenseTitle, next.BasisFromCase, next.Scope }, next.Id);
            if (skipDefense != null) return null;
            if (summary.FinalRequirements == null) return Job(4, new { caseId, caseFacts, selectedDefenses = defenses });
            var requests = summary.FinalRequirements.FinalPrayers
                .Where(x => selection.ExcludedRequests?.Contains(x.Id.GetValueOrDefault()) != true).ToList();
            if (requests.Count == 0)
            {
                run.Transition(ExecutionState.Review, "اختر طلبًا واحدًا على الأقل لتجميع المذكرة.");
                return null;
            }
            var memoInput = new
            {
                caseId, CaseNumber = ReviewedFacts.CaseNumber(caseFacts, summary.CaseNumber) ?? "........",
                summary.CaseType, summary.CourtName,
                ClientName = ReviewedFacts.Value(caseFacts, ReviewedFacts.Client, summary.ClientName) ?? "........",
                ApponentName = ReviewedFacts.Value(caseFacts, ReviewedFacts.Opponent, summary.ApponentName) ?? "........",
                run.Case.DefendingParty, summary.FactAnalysis.LegalFactsSummary,
                defendantsPositions = summary.FactAnalysis.DefendantsPositions.Select(d =>
                    new { d.DefendantName, d.RelationshipToClient, d.PositionSummary }),
                approvedDefenses = defenses.Select(d =>
                {
                    var exp = analyzed[d.Id!.Value];
                    return new { d.DefenseTitle, d.BasisFromCase, d.Type, explanation = new
                    {
                        exp.Introduction, exp.FactualBasis, legalTexts = !reviewSources && run.Report == null ? null : exp.LegalTextsFull, exp.LinkingTextsToFacts,
                        cassationPrecedents = !reviewSources && run.Report == null ? null : exp.CassationPrecedentsFull, exp.LegalApplication,
                        counterArguments = exp.CounterArgumentsAndResponse, exp.LegalEffectOfAcceptance
                    }};
                }),
                finalRequests = requests.Select(x => new { x.RequestLevel, x.RequestText }),
                reviewNotes = WorkflowReview.AssemblyNotes(run)
            };
            if (run.Report == null) return Review(Common.AnalysisHelpers.PromptOutput(
                JsonSerializer.Serialize(memoInput, Common.JsonOptions.Serialize)));
            return Job(5, memoInput);
        }

        if (run.Workflow == Statement)
        {
            var summary = (await claims.GetSummaryByCaseIdAsync(caseId, user, ct)).Data
                ?? throw new InvalidOperationException("Claim summary unavailable");
            if (summary.Step7Output != null) return null;
            if (summary.Step1Output == null) return Job(1, input);
            if (summary.Step2Output == null) return Job(2, input);
            if (summary.Step3Output == null) return Job(3, input);
            if (summary.Step5Output == null) return Job(4, input);
            if (summary.Step6Output == null) return Job(5, input);
            run.Step = 7;
            var html = ClaimDraft.Build(summary, selection.Text, includeReferences: reviewSources);
            if (html == null)
                run.Transition(ExecutionState.Review, "اكتمل التوليد. أكّد أسماء الأطراف وصفاتهم قبل تجميع الصحيفة.");
            else
            {
                if (run.Report == null) return Review(html);
                var corrected = WorkflowReview.CorrectClaim(summary, selection.Text, run);
                if (corrected == null)
                {
                    run.Step = WorkflowReview.BeforeAssembly;
                    run.Decisions = null;
                    run.Transition(ExecutionState.Review, "تعذّر تطبيق تصحيح متداخل أو غير مطابق. راجع المقتطفات واختر تصحيحًا واحدًا لكل موضع.");
                    return null;
                }
                db.AiJobs.Add(new AiJob { CaseId = caseId, StepType = AiStepType.StatementOfClaimsDraft,
                    Status = AiJobStatus.Completed, ResultJson = JsonSerializer.Serialize(new { draftHtml = corrected }),
                    StartedAt = DateTime.UtcNow, CompletedAt = DateTime.UtcNow, PointCost = 0, ChargeState = AiChargeState.NoCharge });
            }
            return null;
        }

        var version = await FindVersionAsync(run.Workflow, caseId, run.RunId, ct);
        if (version == null || version.Id != run.WorkflowId)
        {
            run.Transition(ExecutionState.Cancelled, "تم تغيير نسخة المسار.");
            return null;
        }
        version.CurrentAccessibleStep = Math.Max(version.CurrentAccessibleStep, version.LastCompletedStep);
        var last = plan.Steps.Count;
        for (var stage = 1; stage < last; stage++)
            if (string.IsNullOrWhiteSpace(version.GetStepOutput(stage))) return Job(stage, input);
        if (!string.IsNullOrWhiteSpace(version.GetStepOutput(last))) return null;
        if (run.Report == null)
        {
            var stages = Enumerable.Range(1, last - 1)
                .Where(stage => reviewSources || plan.Steps[stage - 1].StepType != AiStepType.AppealBriefLegalBasis)
                .Select(stage => plan.Steps[stage - 1].DisplayName + "\n" + Common.AnalysisHelpers.PromptOutput(version.GetStepOutput(stage)));
            return Review(string.Join("\n\n", stages));
        }
        var notes = WorkflowReview.AssemblyNotes(run);
        return notes == null ? Job(last, input) : Job(last, new { caseId, selection.SelectedFacts, reviewNotes = notes });
    }

    public static IEnumerable<SelectedFinalRequirementsDefenseDto> Selected(CaseDefensesResultDto list, WorkflowSelection selection)
    {
        foreach (var (items, type) in new[] { (list.DefensesFormal, "Formal"), (list.DefensesSubstantive, "Substantive"),
                     (list.DefensesEvidentiary, "Evidentiary") })
            foreach (var d in items.Where(x => x.Id.HasValue && selection.ExcludedDefenses?.Contains(x.Id.Value) != true))
                yield return new() { Id = d.Id, DefenseTitle = d.DefenseTitle, Type = type, Strength = d.Strength,
                    BasisFromCase = d.BasisFromCase, Scope = d.Scope };
    }
}
