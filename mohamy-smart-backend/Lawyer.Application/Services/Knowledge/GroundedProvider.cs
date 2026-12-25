using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Lawyer.Application.Services.Knowledge;

public sealed class GroundedProvider(IAIProvider provider, ILegalKnowledge knowledge) : IAIProvider
{
    public string ProviderName => provider.ProviderName;
    private static readonly Regex ApprovedDate = new(@"تاريخ تطبيق القانون المعتمد\s*[:：]\s*(\d{4}-\d{2}-\d{2})(?!\d)");
    public static DateOnly? EffectiveDate(string text)
    {
        var dates = ApprovedDate.Matches(text).Select(m => m.Groups[1].Value).Distinct().ToArray();
        return dates.Length == 1 && DateOnly.TryParseExact(dates[0], "yyyy-MM-dd", CultureInfo.InvariantCulture,
            DateTimeStyles.None, out var date) ? date : null;
    }

    public async Task<Result<AIResponse>> SendChatCompletionAsync(string systemPrompt, string userPrompt,
        AIRequestOptions options, CancellationToken cancellationToken)
    {
        if (options.StepType is not { } step ||
            (step != AiStepType.WorkflowReview && WorkflowPlan.ForStep(step) == null))
            return await provider.SendChatCompletionAsync(systemPrompt, userPrompt, options, cancellationToken);

        var query = options.KnowledgeQuery ?? userPrompt;
        var packet = await knowledge.RetrieveAsync(step, query, EffectiveDate(query), cancellationToken);
        var context = Common.AnalysisHelpers.SerializeForPrompt(new
        {
            packet.Branch,
            methods = packet.Cards.Select(c => new { c.Kind, c.Note }),
            sources = packet.Sources.Select(s => step == AiStepType.WorkflowReview
                ? (object)new { s.Reference, s.Kind, s.Body, s.Note }
                : new { s.Id, s.Kind, s.Body, s.Note })
        });
        // Old prompts require the model to invent a full citation object even when no source is available.
        // Use one contract for generating IDs. Only the binder constructs the legacy response objects.
        if (step == AiStepType.AnalysisDefense)
        {
            systemPrompt = Regex.Replace(systemPrompt, @"(?s)MANDATORY RESEARCH OBLIGATION.*?(?=LINKING LAW TO FACTS)", "");
            systemPrompt = Regex.Replace(systemPrompt, @"(?s)CASSATION PRECEDENTS RULES:.*?(?=STYLE & STRUCTURE)", "");
        }
        if (step is AiStepType.AnalysisDefense or AiStepType.LawsuitLegalBasis or AiStepType.AppealBriefLegalBasis)
        {
            systemPrompt = Regex.Replace(systemPrompt,
                """("(?:legal_texts_full|legal_texts|verbatim_articles|cassation_precedents_full|cassation_rulings|cassation_principles)"\s*:\s*)\[\s*\{[^{}]*\}\s*\]""",
                """$1[{"source_id":"string","application_notes":"string"}]""");
        }
        if (step == AiStepType.LawsuitLegalBasis)
            systemPrompt = Regex.Replace(systemPrompt, @"(?s)CRITICAL RULES.*?(?=Output Schema)", "Match the applicable sources to the specific facts. ");
        if (step == AiStepType.LegalWarningClassification)
        {
            systemPrompt = Regex.Replace(systemPrompt, @"(?s)APPLICABLE EGYPTIAN LAW.*?(?=OBJECTIVES:)", "");
            systemPrompt = Regex.Replace(systemPrompt, @"(?m)^1\. CLASSIFY.*$", "1. Classify the warning using established facts.");
            systemPrompt = Regex.Replace(systemPrompt, @"(?m)^2\. IDENTIFY.*$|^- .articles. must list.*$", "");
            systemPrompt += "\nFor legalBasis.articles use only the exact applicable [[L...]] token, or an empty string.";
        }
        // Legacy checklists include law numbers and sample dates that can conflict with a time-scoped source.
        systemPrompt = Regex.Replace(systemPrompt, @"(?im)^[ \t]*[-*][^\n{}]*(?:\b(?:Articles?|Laws?)\s+(?:No\.?\s*)?\d|\d{1,3}/(?:19|20)\d{2})[^\n{}]*$", "");
        if (step is AiStepType.LegalWarningBodyDraft or AiStepType.LegalWarningAssembly)
        {
            systemPrompt = Regex.Replace(systemPrompt, @"(?im)^.*(?:article integration|citation of the applicable|preserve all legal article|legal basis footer|preserving all legal article).*$", "");
            systemPrompt += "\nضع الإحالة في المتن مرة واحدة برمز المصدر فقط. اجعل keyPoints إن طُلبت عبارات واقعية فقط بلا أرقام مواد أو كائنات.";
        }
        if (step == AiStepType.LawsuitRequests)
            systemPrompt += "\nاترك legal_reference فارغًا لكل طلب. الأسانيد موجودة في خطوة السند القانوني. اقتصر في صياغة المصاريف على المصروفات ومقابل أتعاب المحاماة. لا تضف طلبًا لم يأذن به الموكل.";
        if (step is AiStepType.ExecRequestDrafting or AiStepType.ExecRequestAssembly)
            systemPrompt += "\nحدّد جهة تقديم طلب التنفيذ من الوجهة الصريحة في الوقائع المعتمدة فقط. لا تفترض أن محكمة الحكم هي محكمة التنفيذ. عند التعارض أو الاستبعاد اترك جهة التنفيذ منقطة.";
        var instructions = systemPrompt + "\n" + CitationPolicy.Instructions(step) + "\n" + context;
        var allowed = string.Join("، ", packet.Sources.Select(s => $"{s.Kind} [[{s.Id}]]"));
        if (step == AiStepType.DefenseMemoDraft)
            instructions += "\n" + (allowed.Length == 0 ? "لا تدرج أي إحالة في هذا الجزء." :
                $"الرموز الوحيدة المسموحة في الصياغة هي {allowed}. انسخ الرمز كاملاً بحرفه وأرقامه. لا تضع رمز حكم بعد عبارة تقدم نص قانون.");
        var policy = new CitationPolicy(packet);
        AIUsageMetadata? usage = null;
        for (int attempt = 0; attempt < 2; attempt++)
        {
            var response = await provider.SendChatCompletionAsync(instructions, userPrompt,
                options with { Grounded = true }, cancellationToken);
            if (!response.Succeeded || response.Data == null) return response;
            if (response.Data.Usage is { } u)
                usage = new((usage?.InputTokens ?? 0) + u.InputTokens, (usage?.OutputTokens ?? 0) + u.OutputTokens,
                    (usage?.TotalTokens ?? 0) + u.TotalTokens);
            try
            {
                var output = step == AiStepType.WorkflowReview
                    ? WorkflowReview.AttachEvidence(response.Data.Content, packet)
                    : policy.Apply(response.Data.Content, step);
                output = CitationPolicy.CheckScope(step, output, query);
                response.Data = new AIResponse(output, usage);
                return response;
            }
            catch (Exception e) when (e is InvalidDataException or JsonException)
            {
                if (step == AiStepType.DefenseMemoDraft)
                {
                    // Never substitute a similar-looking law/case ID. Retry with the exact tokens.
                    instructions += "\nرُفض التنسيق السابق. أعد مقطع HTML فقط. تجنّب أي إحالة لست متأكدًا منها ولا تكتب أرقامًا من الواقعة كرموز.";
                    if (allowed.Length > 0) instructions += " التزم حرفيًا بهذه القائمة وحدها " + allowed;
                    continue;
                }
                if (step is not (AiStepType.AnalysisDefense or AiStepType.LawsuitLegalBasis or AiStepType.AppealBriefLegalBasis))
                {
                    instructions += "\nأعد الرد بنفس البنية المطلوبة، دون أرقام مواد أو طعون مكتوبة يدوياً أو حقول إضافية. لا تدرج أي كائنات بدلاً من النصوص.";
                    continue;
                }
                instructions += "\nرُفض الرد. أعد الشكل المطلوب بلا إحالات حرة. في مصفوفات النصوص والأحكام ضع فقط { \"source_id\": \"معرف متاح\", \"application_notes\": \"وجه الانطباق\" } أو مصفوفة فارغة. لا تكتب رقم أو تاريخ أي سند بنفسك.";
            }
        }
        return Result<AIResponse>.Error(HttpStatusCode.UnprocessableEntity,
            "تعذرت مطابقة الأسانيد أو بنية الاستجابة. لم يُعتمد النص. راجع موضوع النزاع وتاريخ تطبيق القانون.");
    }
}
