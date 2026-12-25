using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Lawyer.Application.Common;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;

namespace Lawyer.Application.Services.Workflows;

public static class WorkflowEvidence
{
    public static string Check(AiStepType step, string json, string facts)
    {
        if (step is not (AiStepType.AppealBriefJudgmentData or AiStepType.AdminComplaintAssembly or AiStepType.ExecRequestAssembly or
            AiStepType.LegalWarningAssembly or AiStepType.AppealBriefAssembly))
            return json;
        if (JsonNode.Parse(json) is not JsonObject root) return json;

        if (step == AiStepType.AppealBriefJudgmentData)
        {
            var judgment = root["judgment_data"] ?? root["judgmentData"];
            var parties = judgment?["parties"]?.ToString() ?? "";
            if (parties.Contains("النيابة العامة") && !facts.Contains("النيابة") &&
                !Regex.IsMatch(facts, "جنح|جناي|جنائي"))
                throw new SchemaValidationException("appeal-brief", (int)step, "طرف غير مثبت في وقائع الحكم. راجع صفة أطراف الاستئناف.", "");
            return json;
        }

        var key = new[] { "documentText", "document_text", "fullAppealText", "full_appeal_text" }.FirstOrDefault(root.ContainsKey);
        if (key == null) return json;
        var body = root[key]?.ToString();
        if (string.IsNullOrWhiteSpace(body)) return json;
        body = ReviewedFacts.CleanDocument(AnalysisHelpers.NormalizeCompanySalutation(body));
        body = Regex.Replace(body, @"(?m)^[^\n]{0,45}(?:عنوان|مقيم|مقر|يعلن في)[^\n]{0,140}$", m => ReviewedFacts.BlankUnknown(m.Value));
        if (step == AiStepType.ExecRequestAssembly && !Regex.IsMatch(facts, @"(?:صدر|يصدر|صدور|قضى|حكم)[^.\n]{0,55}وقف التنفيذ"))
            body = Regex.Replace(body, @"(?:و?لم يصدر|و?لا يوجد|و?عدم صدور|و?لا يوجد ما يفيد صدور)[^\.،؛\n<]{0,60}(?:بوقف التنفيذ|بوقف تنفيذ الحكم|يوقف التنفيذ)[^\.،؛\n<]*", "حالة وقف التنفيذ تحتاج إلى تحقق");
        root[key] = body;
        if (step == AiStepType.AdminComplaintAssembly)
        {
            // Only remove generated document datelines, never dates in the facts narrative.
            root[key] = Regex.Replace(body, @"(?m)^[ \t*]*(?:التاريخ|تاريخ التحرير|تحرير[ًا]* في|حرر في)[ \t:：/-]*[٠-٩0-9][^\r\n<]*($|\r?\n)", "");
            return root.ToJsonString();
        }

        if (step != AiStepType.ExecRequestAssembly) return root.ToJsonString();
        if (Regex.IsMatch(facts, @"(?:توجد|يوجد|هناك|قائم|وجود)\s+(?:[إا]شكال|[إا]شكالات)[^.\n؛]{0,60}(?:معلق|قائم|منظور|لم يفصل)") &&
            !Regex.IsMatch(body, @"[إا]شكال[^.\n؛]{0,100}(?:معلق|قائم|منظور|لم يفصل|لم يتم الفصل)"))
            throw new SchemaValidationException("exec-request", (int)step, "لم يوضح الطلب حالة إشكال التنفيذ المعلّق. راجع المبررات قبل إعادة التجميع.", "");
        return root.ToJsonString();
    }
}
