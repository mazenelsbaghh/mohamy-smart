using System;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Lawyer.Core.Models;
using Lawyer.Application.Services.Workflows;

namespace Lawyer.Application.Common
{
    public static class AnalysisHelpers
    {
        public static string CleanJsonResponse(string? jsonText)
        {
            if (string.IsNullOrWhiteSpace(jsonText)) return string.Empty;
            jsonText = jsonText.Trim();
            if (jsonText.StartsWith("```json", StringComparison.OrdinalIgnoreCase))
                jsonText = jsonText.Substring(7);
            else if (jsonText.StartsWith("```", StringComparison.OrdinalIgnoreCase))
                jsonText = jsonText.Substring(3);

            if (jsonText.EndsWith("```", StringComparison.OrdinalIgnoreCase))
                jsonText = jsonText.Substring(0, jsonText.Length - 3);

            return jsonText.Trim();
        }

        public static bool IsValidJson(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return false;
            try
            {
                using var _ = JsonDocument.Parse(text);
                return true;
            }
            catch
            {
                return false;
            }
        }

        public static string TryExtractJsonPayload(string text)
        {
            if (string.IsNullOrWhiteSpace(text)) return string.Empty;

            text = text.Trim();
            
            var match = Regex.Match(text, @"```(?:json)?\s*([\s\S]*?)\s*```", RegexOptions.IgnoreCase);
            if (match.Success)
            {
                var candidateBlock = match.Groups[1].Value.Trim();
                if (IsValidJson(candidateBlock)) return candidateBlock;
            }

            if (IsValidJson(text)) return text;

            var objectStart = text.IndexOf('{');
            if (objectStart >= 0)
            {
                int braceCount = 0;
                for (int i = objectStart; i < text.Length; i++)
                {
                    if (text[i] == '{') braceCount++;
                    else if (text[i] == '}') braceCount--;

                    if (braceCount == 0)
                    {
                        var candidate = text.Substring(objectStart, i - objectStart + 1).Trim();
                        if (IsValidJson(candidate)) return candidate;
                        break;
                    }
                }
                
                var objectEnd = text.LastIndexOf('}');
                if (objectEnd > objectStart)
                {
                    var candidate = text.Substring(objectStart, objectEnd - objectStart + 1).Trim();
                    if (IsValidJson(candidate)) return candidate;
                }

                var candidateRepair = RepairTruncatedJson(text.Substring(objectStart).Trim());
                if (IsValidJson(candidateRepair)) return candidateRepair;
            }

            // An array inside a broken object is only part of the answer.
            var arrayStart = text.IndexOf('[');
            if (arrayStart >= 0 && (objectStart < 0 || arrayStart < objectStart))
            {
                int bracketCount = 0;
                for (int i = arrayStart; i < text.Length; i++)
                {
                    if (text[i] == '[') bracketCount++;
                    else if (text[i] == ']') bracketCount--;

                    if (bracketCount == 0)
                    {
                        var candidate = text.Substring(arrayStart, i - arrayStart + 1).Trim();
                        if (IsValidJson(candidate)) return candidate;
                        break;
                    }
                }
                
                var arrayEnd = text.LastIndexOf(']');
                if (arrayEnd > arrayStart)
                {
                    var candidate = text.Substring(arrayStart, arrayEnd - arrayStart + 1).Trim();
                    if (IsValidJson(candidate)) return candidate;
                }

                var candidateRepair = RepairTruncatedJson(text.Substring(arrayStart).Trim());
                if (IsValidJson(candidateRepair)) return candidateRepair;
            }

            var cleanedText = CleanJsonResponse(text);
            var repaired = RepairTruncatedJson(cleanedText);
            if (IsValidJson(repaired)) return repaired;

            return text;
        }

        // Adds one forgotten final closer. Anything more means the answer was cut off,
        // and closing it would present partial (and paid) work as complete.
        public static string RepairTruncatedJson(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return json;

            try
            {
                using var _ = JsonDocument.Parse(json);
                return json;
            }
            catch { }

            int closeBraces = 0, closeBrackets = 0;
            bool inStr = false, escape = false;
            foreach (char c in json)
            {
                if (escape) { escape = false; continue; }
                if (c == '\\') { escape = true; continue; }
                if (c == '"') { inStr = !inStr; continue; }
                if (inStr) continue;
                if (c == '{') closeBraces++;
                else if (c == '}') closeBraces--;
                else if (c == '[') closeBrackets++;
                else if (c == ']') closeBrackets--;
            }

            if (inStr || closeBrackets < 0 || closeBraces < 0 || closeBrackets + closeBraces != 1) return json;
            return json + (closeBrackets == 1 ? "]" : "}");
        }

        // Marks lawyer, client and document text as data. The text cannot close its own block.
        public static string AsData(string tag, string? text)
        {
            var data = text ?? "";
            string previous;
            // Repeat, because removing one tag can join the pieces around it into another.
            do
            {
                previous = data;
                data = Regex.Replace(data, $@"<\s*/?\s*{tag}\b[^>]*>", "", RegexOptions.IgnoreCase);
            } while (data != previous);
            return $"<{tag}>\n{data}\n</{tag}>";
        }

        public static object DeserializeOutput(string normalizedJson)
        {
            return StepOutputSchemas.Normalize(0, normalizedJson);
        }

        public static object DeserializeOutput(int stepType, string rawAiOutput)
        {
            return StepOutputSchemas.Normalize(stepType, rawAiOutput);
        }

        // An explicit empty selection must never fall back to the original case.
        private static readonly JsonSerializerOptions PromptJson = new(JsonOptions.Serialize)
        {
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
        };

        public static (string? Facts, string Additional) ReadWorkflowInput(string? input)
        {
            if (string.IsNullOrWhiteSpace(input)) return (null, "");
            if (!input.TrimStart().StartsWith("{")) return (input, "");
            using var doc = JsonDocument.Parse(input);
            var fields = doc.RootElement.EnumerateObject().ToDictionary(p => p.Name, p => p.Value, StringComparer.OrdinalIgnoreCase);
            string? facts = null;
            foreach (var key in new[] { "selectedFacts", "caseFacts", "facts" })
            {
                if (!fields.Remove(key, out var value) || facts != null) continue;
                facts = value.ValueKind switch
                {
                    JsonValueKind.Array => string.Join("\n\n", value.EnumerateArray().Select(v => v.GetString())),
                    JsonValueKind.String => value.GetString() ?? "",
                    _ => ""
                };
            }
            fields.Remove("caseId");
            return (facts, fields.Count == 0 ? "" : JsonSerializer.Serialize(fields, PromptJson));
        }

        public static string SerializeForPrompt<T>(T payload) => JsonSerializer.Serialize(payload, PromptJson);

        public static string PromptOutput(string? value)
        {
            if (string.IsNullOrWhiteSpace(value)) return "";
            try { return JsonSerializer.Serialize(JsonSerializer.Deserialize<JsonElement>(value), PromptJson); }
            catch (JsonException) { return value; }
        }

        public static string NormalizeCompanySalutation(string value) =>
            Regex.Replace(value, @"(?<!\p{L})(?:السيد|السيدة)[ \t]*[/،:]?[ \t]+(?=شركة\s)", "");

        // A venue objection cannot be inferred from the mere absence of an address.
        public static bool UnsupportedVenue(string? text, string? facts)
        {
            static string Plain(string? value) => Regex.Replace(value ?? "", @"[\u064B-\u065Fـ]", "");
            var venue = Regex.IsMatch(Plain(text), @"(?:اختصاص|مختص)[^.\n]{0,45}(?:محلي|مكانيا)|خارج (?:نطاق|دائرة)");
            if (!venue) return false;
            var source = Plain(facts);
            // Only the actual answers are evidence, not the AI's questions.
            source = Regex.Replace(source, @"(?m)^.*?— إجابة المحامي: ", "");
            return !Regex.IsMatch(source, @"(?:اختصاص|مختص)[^.\n]{0,45}(?:محلي|مكانيا)|خارج (?:نطاق|دائرة)|(?:موطن|مقر|عنوان|يقيم|تقع)[^.\n]{2,55}(?:بمدينة|بمحافظة|بشارع|في |ب[اأ]ل|شارع |محافظة )");
        }

        public const string EvidenceRules = """
            إذا وردت قرارات المحامي في reviewNotes فاعتمد التأكيد والتصحيح واستبعد المحذوف في كامل الصياغة، ولا تورد الملاحظات نفسها في المستند.
            الوقائع المختارة وإجابات المحامي وحدها مصدر الوقائع، ولا تعتبر نص السؤال أو الاحتمالات أو الأمثلة أو مخرجات سابقة دليلاً.
            لا تضف طرفًا أو عنوانًا أو تاريخ تحرير أو قيدًا لم يذكره المصدر. لا تستنتج موطن طرف أو اختصاصًا محليًا من غياب العنوان.
            لا تقترح دفعًا أو طلبًا بعدم الاختصاص المحلي بناءً على سكوت الوقائع عن الموطن، ولا تستخدم لقب السيد أو السيدة للشركات.
            لا تعتبر الشركة شخصًا طبيعيًا ولا تطلب رقمًا قوميًا لها. عند تعارض الأسماء حافظ على البيانات المسجلة دون إضافة صفات غير مؤكدة.
            حافظ على القيود والإشكالات المعلقة دون افتراض زوالها. تجنب تكرار العناوين والطلبات، ولا تملأ النقص بعبارات وصفية أو أرقام وهمية.
            """;

        public static string BuildCaseContext(Case c, string? caseTypeName = null, string? selectedFacts = null,
            Func<string, string>? formatFacts = null)
        {
            var sb = new StringBuilder();
            sb.AppendLine(EvidenceRules);
            var clientName = ReviewedFacts.Value(selectedFacts, ReviewedFacts.Client, c.ClientName)?.Trim() ?? "غير معلوم";
            var opponentName = ReviewedFacts.Value(selectedFacts, ReviewedFacts.Opponent, c.ApponentName)?.Trim() ?? "غير معلوم";
            var number = ReviewedFacts.CaseNumber(selectedFacts, c.Number);
            sb.AppendLine("لا تنقل رقم الملف الداخلي إلى صحيفة جديدة أو إنذار أو شكوى. لا تفترض تمام المستندات أو تقديمها أو توافر أصولها أو إعلان الحكم أو استيفاء الميعاد. التزم بنوع النزاع ولا تخلط بين المدني والجنائي. لا تضف حجزاً أو إجراءً لم يطلبه المحامي. اترك تاريخ تحرير المستند وتاريخ الجلسة غير المذكورين منقطين بالكامل بما فيهما السنة.");
            sb.AppendLine("غير معلوم لا يعني الإثبات أو النفي. اترك المجهول منقطًا في الحقول واحذف الادعاء غير الثابت من السرد. لا تستنتج وقف التنفيذ أو عدمه من وجود إشكال. التزم بأسماء الشركات وصفاتها في جميع الفقرات والطلبات.");
            var defendingParty = NormalizeDefendingParty(c.DefendingParty);
            var representedPartyName = defendingParty == "opponent" ? opponentName : clientName;
            var opposingPartyName = defendingParty == "opponent" ? clientName : opponentName;

            sb.AppendLine("تعليمات تمثيل إلزامية:");
            sb.AppendLine($"- موكل المكتب/المحامي المسجل في القضية: {clientName}");
            sb.AppendLine($"- الخصم/الطرف المقابل المسجل في القضية: {opponentName}");
            sb.AppendLine($"- الطرف الذي يجب حماية موقفه والدفاع عنه في هذا المسار: {representedPartyName}");
            sb.AppendLine($"- الطرف المقابل لهذا المسار: {opposingPartyName}");
            sb.AppendLine("- لا تنشئ دفوعًا أو طلبات أو صياغات تضر بالطرف الذي يجب حماية موقفه.");
            sb.AppendLine();

            if (!string.IsNullOrWhiteSpace(c.DefendingParty))
                sb.AppendLine($"الطرف المُمَثَّل: {(defendingParty == "client" ? $"الموكل ({clientName})" : $"الخصم/الطرف الآخر ({opponentName})")}");
            if (!string.IsNullOrWhiteSpace(number))
                sb.AppendLine($"رقم القضية: {number}");
            if (!string.IsNullOrWhiteSpace(c.Court))
                sb.AppendLine($"الجهة/المحكمة: {c.Court}");
            if (selectedFacts == null && !string.IsNullOrWhiteSpace(c.Title))
                sb.AppendLine($"عنوان القضية: {c.Title}");
            // Use navigation property if loaded, otherwise fall back to resolved name
            var resolvedTypeName = c.CaseType?.Title ?? caseTypeName;
            if (!string.IsNullOrWhiteSpace(resolvedTypeName))
                sb.AppendLine($"نوع القضية (حسب اختيار المحامي): {resolvedTypeName}");
            // The description may repeat facts the lawyer left out of this review.
            if (selectedFacts == null && !string.IsNullOrWhiteSpace(c.Description))
                sb.AppendLine($"وصف/تفاصيل القضية: {c.Description}");
            var facts = selectedFacts ?? c.Facts;
            if (!string.IsNullOrWhiteSpace(facts))
                sb.AppendLine($"وقائع القضية: {formatFacts?.Invoke(facts) ?? AsData("user_facts", facts)}");
            if (selectedFacts == null && !string.IsNullOrWhiteSpace(c.LegalClaims))
                sb.AppendLine($"الطلبات أو الغاية القانونية: {c.LegalClaims}");
            if (!string.IsNullOrWhiteSpace(c.InternalRegulationsContext))
                sb.AppendLine(c.InternalRegulationsContext);
            return sb.ToString().Trim();
        }

        private static string NormalizeDefendingParty(string? value)
            => string.Equals(value, "opponent", StringComparison.OrdinalIgnoreCase) ? "opponent" : "client";
        public static string BuildPreviousStepsContext<TWorkflow>(TWorkflow workflow, int currentStep) where TWorkflow : WorkflowBase
        {
            var sb = new StringBuilder();
            for (int i = 1; i < currentStep; i++)
            {
                var output = workflow.GetStepOutput(i);
                if (!string.IsNullOrWhiteSpace(output))
                {
                    sb.AppendLine($"الخطوة {i}: {output}");
                }
            }
            return sb.ToString().Trim();
        }
    }
}
