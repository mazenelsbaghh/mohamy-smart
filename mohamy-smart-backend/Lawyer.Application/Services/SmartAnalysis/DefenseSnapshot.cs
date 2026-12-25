using System.Text.Json;
using System.Text.Json.Nodes;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;

namespace Lawyer.Application.Services.SmartAnalysis;

/// <summary>
/// Keeps a restorable copy of the defence workflow before paid outputs are replaced or deleted.
/// Outputs use the same shape the dashboard saves: 1 analysis, 2 defenses, 3 defense analyses, 4 requests, 5 memo.
/// </summary>
internal static class DefenseSnapshot
{
    internal const string WorkflowType = Workflows.WorkflowPlan.Defense;
    private const string LegacyWorkflowType = "DefenseMemo";

    internal static readonly AiStepType[] AfterFacts =
        [AiStepType.GenerateDefenses, AiStepType.AnalysisDefense, AiStepType.FinalRequirements, AiStepType.DefenseMemoDraft];
    internal static readonly AiStepType[] AfterDefenses =
        [AiStepType.AnalysisDefense, AiStepType.FinalRequirements, AiStepType.DefenseMemoDraft];
    internal static readonly AiStepType[] AfterRequests = [AiStepType.DefenseMemoDraft];

    /// <summary>Adds the snapshot to the current unit of work. The caller saves it with the deletion.</summary>
    internal static async Task<bool> AddAsync(IUnitOfWork unit, Guid caseId, string reason, CancellationToken ct)
    {
        var caseEntity = await unit.Repository<Case>().FirstOrDefaultAsync(x => x.Id == caseId, ct, x => x.CaseType);
        if (caseEntity == null) return false;

        var facts = await unit.Repository<FactAnalysis>().FirstOrDefaultAsync(x => x.CaseId == caseId, ct);
        var defenses = await unit.Repository<Defense>().WhereAsync(x => x.CaseId == caseId, ct);
        var prayers = await unit.Repository<FinalPrayer>().WhereAsync(x => x.CaseId == caseId, ct);
        var memos = await unit.Repository<AiJob>().WhereAsync(x => x.CaseId == caseId &&
            x.StepType == AiStepType.DefenseMemoDraft && x.ResultJson != null &&
            x.Status != AiJobStatus.Queued && x.Status != AiJobStatus.Processing, ct);
        var memo = memos.OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id)
            .Select(x => x.ResultJson).FirstOrDefault(x => ReadMemo(x).Html != null);

        var outputs = Build(facts, defenses, prayers, memo, caseEntity);
        if (outputs.Count == 0) return false;

        await unit.Repository<WorkflowSnapshot>().AddAsync(new WorkflowSnapshot
        {
            CaseId = caseId,
            LawyerId = caseEntity.LawyerId.ToString(),
            WorkflowType = WorkflowType,
            OutputsJson = outputs.ToJsonString(Common.JsonOptions.Serialize),
            CurrentStep = LastStep(outputs),
            Label = $"{reason} — {DateTime.UtcNow:yyyy-MM-dd HH:mm}",
            CreatedAt = DateTime.UtcNow
        });
        return true;
    }

    /// <summary>Removes finished jobs whose results the dashboard would otherwise load back into cleared steps.</summary>
    internal static async Task ClearFinishedJobsAsync(IUnitOfWork unit, Guid caseId, AiStepType[] steps, CancellationToken ct)
    {
        var jobs = await unit.Repository<AiJob>().WhereTrackedAsync(x => x.CaseId == caseId && steps.Contains(x.StepType) &&
            x.Status != AiJobStatus.Queued && x.Status != AiJobStatus.Processing && x.ChargeState != AiChargeState.Held, ct);
        foreach (var job in jobs) unit.Repository<AiJob>().Delete(job);
    }

    internal static string NormalizeType(string type) => type == LegacyWorkflowType ? WorkflowType : type;

    /// <summary>Converts rows written as raw tables under "DefenseMemo" to the shape above.</summary>
    internal static (string OutputsJson, int CurrentStep)? ReadLegacy(string type, string outputsJson)
    {
        if (type != LegacyWorkflowType) return null;
        try
        {
            if (JsonNode.Parse(outputsJson) is not JsonObject old || !old.Any(x => x.Value is JsonArray)) return null;
            List<T> Rows<T>(string key) => old[key] is JsonArray rows ? rows.Deserialize<List<T>>() ?? [] : [];
            var memo = (old["4"] as JsonArray)?.OfType<JsonObject>()
                .Where(x => (string?)x["StepType"] == nameof(AiStepType.DefenseMemoDraft))
                .Select(x => (string?)x["ResultJson"]).LastOrDefault(x => ReadMemo(x).Html != null);
            var outputs = Build(Rows<FactAnalysis>("1").FirstOrDefault(), Rows<Defense>("2"), Rows<FinalPrayer>("3"), memo, null);
            return outputs.Count == 0 ? null : (outputs.ToJsonString(Common.JsonOptions.Serialize), LastStep(outputs));
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException)
        {
            return null;
        }
    }

    private static int LastStep(JsonObject outputs) =>
        outputs.Select(x => int.TryParse(x.Key, out var step) ? step : 0).Max();

    private static JsonObject Build(FactAnalysis? facts, IEnumerable<Defense> defenses, IEnumerable<FinalPrayer> prayers,
        string? memo, Case? caseEntity)
    {
        var outputs = new JsonObject();
        if (facts != null)
            outputs["1"] = new JsonObject
            {
                ["caseType"] = caseEntity?.CaseType?.Title ?? "",
                ["caseNumber"] = caseEntity?.Number ?? "",
                ["courtName"] = caseEntity?.Court ?? "",
                ["legalFactsSummary"] = Parse(facts.LegalFactsSummaryJson),
                ["defendantsPositions"] = Parse(facts.DefendantsPositionsJson),
                ["evidenceMap"] = Parse(facts.EvidenceMapJson),
                ["legalAndTechnicalReviewPoints"] = Parse(facts.LegalAndTechnicalReviewPointsJson),
                ["potentialLegalCharacterization"] = Parse(facts.PotentialLegalCharacterizationJson)
            };

        var all = defenses.OrderByDescending(x => x.Strength).ToList();
        if (all.Count > 0)
        {
            JsonArray Group(DefenseType type) => new(all.Where(x => x.Type == type).Select(x => (JsonNode)new JsonObject
            {
                ["id"] = x.Id.ToString(),
                ["defenseTitle"] = x.DefenseTitle,
                ["basisFromCase"] = x.BasisFromCase,
                ["scope"] = x.Scope,
                ["strength"] = x.Strength.ToString()
            }).ToArray());
            outputs["2"] = new JsonObject
            {
                ["defensesFormal"] = Group(DefenseType.Formal),
                ["defensesSubstantive"] = Group(DefenseType.Substantive),
                ["defensesEvidentiary"] = Group(DefenseType.Evidentiary)
            };

            var analyses = new JsonObject();
            foreach (var defense in all)
                if ((Parse(defense.AnalysisJson) as JsonObject)?["memorandum"] is JsonObject memorandum)
                    analyses[defense.Id.ToString()] = memorandum.DeepClone();
            if (analyses.Count > 0) outputs["3"] = analyses;
        }

        var requests = prayers.OrderBy(x => x.DisplayOrder).Select(x => (JsonNode)new JsonObject
        {
            ["id"] = x.Id.ToString(),
            ["requestText"] = x.RequestText,
            ["requestLevel"] = x.Level switch
            {
                RequestLevel.Subsidiary => "احتياطي",
                RequestLevel.TotalSubsidiary => "احتياطي كلي",
                _ => "أصلي"
            }
        }).ToArray();
        if (requests.Length > 0) outputs["4"] = new JsonObject { ["finalPrayers"] = new JsonArray(requests) };

        var (html, approvedAt, appliedReview) = ReadMemo(memo);
        if (html != null)
        {
            outputs["5"] = html;
            if (approvedAt != null) outputs["approvedAt"] = approvedAt;
            if (appliedReview != null) outputs["appliedReview"] = appliedReview;
        }
        return outputs;
    }

    private static (string? Html, string? ApprovedAt, string? AppliedReview) ReadMemo(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return default;
        static string? Text(JsonNode? node) => node is JsonValue value && value.TryGetValue<string>(out var text) &&
            !string.IsNullOrWhiteSpace(text) ? text : null;
        try
        {
            var node = JsonNode.Parse(json);
            return node is JsonObject memo
                ? (Text(memo["memoHtml"] ?? memo["MemoHtml"]), Text(memo["approvedAt"]), Text(memo["appliedReview"]))
                : (Text(node), null, null);
        }
        catch (JsonException)
        {
            // Older drafts can contain unwrapped HTML.
            return json.TrimStart()[0] is '{' or '[' ? default : (json, null, null);
        }
    }

    private static JsonNode? Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonNode.Parse(json); }
        catch (JsonException) { return null; }
    }
}
