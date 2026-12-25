using Lawyer.Application.Dtos.Case;
using Lawyer.Core.Models;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Lawyer.Application.Services.Workflows;

public static class ReviewedFacts
{
    public const string Note = "توضيحات إضافية من المحامي:";
    public const string Unknown = "غير معلوم";
    public const string Client = "اسم الموكل المعتمد", Opponent = "اسم الخصم المعتمد", Number = "رقم القضية المعتمد";
    public const string Stay = "حالة وقف التنفيذ";
    public static string Clean(string? text) => Regex.Replace(text ?? "", @"\s+", " ").Trim();
    public static string Digits(string text) => string.Concat(text.Select(c => c is >= '٠' and <= '٩' ? (char)('0' + c - '٠') : c));

    public static string? CaseNumber(string? text, string? recorded)
    {
        if (text == null) return recorded;
        var visible = !string.IsNullOrWhiteSpace(recorded) &&
            Regex.IsMatch(Digits(text.Split(Note)[0]), @"(?<!\d)" + Regex.Escape(Digits(recorded)) + @"(?!\d)");
        return Value(text, Number, visible ? recorded : null);
    }

    public static string? Value(string? text, string field, string? fallback)
    {
        var index = text?.LastIndexOf(Note, StringComparison.Ordinal) ?? -1;
        if (index < 0) return fallback;
        var answer = Regex.Match(text![index..], "(?m)^" + Regex.Escape(field) + @": ([^\r\n]+)").Groups[1].Value.Trim();
        return answer == Unknown ? null : answer.Length > 0 ? answer : fallback;
    }

    public static IEnumerable<ClarifyFactsQuestionDto> Required(Case c, string facts, string route)
    {
        foreach (var (field, name) in new[] { (Client, c.ClientName), (Opponent, c.ApponentName), (Number, c.Number) })
        {
            if (field == Number && (string.IsNullOrWhiteSpace(name) || route is not ("appeal-brief" or "ruling-analysis" or "exec-request" or "defense-memo"))) continue;
            if (!string.IsNullOrWhiteSpace(name) && Regex.IsMatch(Digits(facts), @"(?<![\p{L}\d])و?" + Regex.Escape(Digits(name.Trim())) + @"(?![\p{L}\d])")) continue;
            yield return new() { Field = field, QuestionText = $"ما {field} في هذه النسخة؟ راجع المسجّل أو اكتب التصحيح كاملًا.",
                SuggestedOptions = string.IsNullOrWhiteSpace(name) ? [Unknown] : [Clean(name), Unknown] };
        }
        if (route == "exec-request" && Regex.IsMatch(facts, "[إا]شكال") && !Regex.IsMatch(facts, "وقف التنفيذ|وقف تنفيذ الحكم"))
            yield return new() { Field = Stay, QuestionText = "هل صدر قرار بوقف التنفيذ؟ وجود إشكال وحده لا يحسم ذلك.",
                SuggestedOptions = ["صدر قرار بوقف التنفيذ", "لم يصدر قرار بوقف التنفيذ", Unknown] };
    }

    public static void Prepare(ClarifyFactsResponseDto response, Case c, string facts, string route)
    {
        var questions = Required(c, facts, route).ToList();
        var seen = new HashSet<string>();
        foreach (var question in response.Questions)
        {
            var text = Clean(question.QuestionText);
            if (text.Length is < 6 or > 450 || !Regex.IsMatch(text, "[ء-ي]")) throw new JsonException("Invalid question");
            if (!seen.Add(Regex.Replace(text, @"[\p{P}\s\p{Mn}]", ""))) continue;
            if (questions.Any(x => x.Field == Stay) && Regex.IsMatch(text, "وقف (?:ال)?تنفيذ|إيقاف (?:ال)?تنفيذ")) continue;
            if (questions.Any(x => x.Field is Client or Opponent) &&
                Regex.IsMatch(text, "هو (نفس|ذا|عين)|هي (نفس|ذا|عين)|تطابق الاس|اختلاف الاس|ما (?:هو )?الاسم|الاسم الصحيح")) continue;
            foreach (var (field, recorded, role) in new[] { (Client, c.ClientName, "الموكل"), (Opponent, c.ApponentName, "الطرف الآخر") })
            {
                if (!questions.Any(x => x.Field == field) || string.IsNullOrWhiteSpace(recorded)) continue;
                text = Regex.Replace(text, @"(?<!\p{L})" + Regex.Escape(recorded) + @"(?!\p{L})", role);
                question.SuggestedOptions.RemoveAll(x => x.Contains(recorded));
            }
            question.QuestionText = text;
            question.SuggestedOptions = question.SuggestedOptions.Select(Clean)
                .Where(x => x.Length is > 0 and <= 300 && !Regex.IsMatch(x, "غير معلوم|لا أعلم|غير معروف|أخرى|لا أعرف|لم يرد"))
                .Distinct().Take(3).Append(Unknown).ToList();
            questions.Add(question);
        }
        response.Questions = questions;
    }

    public static bool Valid(WorkflowSelection selection, Case c, string route)
    {
        var facts = selection.SelectedFacts.Where(x => !x.StartsWith(Note)).ToArray();
        if (facts.Length == 0 || facts.Any(x => !Clean(c.Facts).Contains(Clean(x)))) return false;
        try
        {
            using var doc = JsonDocument.Parse(selection.Review ?? "{}");
            var root = doc.RootElement;
            if (!root.GetProperty("done").GetBoolean() || root.GetProperty("skipped").GetBoolean() ||
                !root.GetProperty("reviewedFacts").EnumerateArray().Select(x => x.GetString()).SequenceEqual(facts)) return false;
            var fields = new HashSet<string>();
            var lines = new List<string>();
            var index = 0;
            foreach (var q in root.GetProperty("questions").EnumerateArray())
            {
                var a = root.GetProperty("answers").GetProperty((index++).ToString());
                var value = a.GetProperty("selected").GetString();
                var answer = Clean(value == "__custom__" ? a.GetProperty("custom").GetString() : value);
                if (answer.Length is 0 or > 2000) return false;
                if (q.TryGetProperty("field", out var key) && key.GetString() is string field)
                {
                    if (field is not (Client or Opponent or Number or Stay) || !fields.Add(field)) return false;
                    lines.Add($"{field}: {answer}");
                }
                else lines.Add(Clean(q.GetProperty("questionText").GetString()) + " — إجابة المحامي: " + answer);
            }
            if (Required(c, string.Join("\n", facts), route).Any(q => !fields.Contains(q.Field!))) return false;
            return selection.SelectedFacts.SequenceEqual(lines.Count == 0 ? facts : facts.Append(Note + "\n" + string.Join("\n", lines)));
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or KeyNotFoundException) { return false; }
    }

    public static string CleanDocument(string text)
    {
        text = Regex.Replace(text, @"المادة\s+المادة", "المادة");
        text = Regex.Replace(text, @"(?<=الموافق)([ \t.]*\/[ \t.]*\/[ \t]*)[٠-٩0-9]{4}م?", "$1........");
        text = Regex.Replace(text, @"لم\s+ي[َُِّْ]*ح[َُِّْ]*د[َُِّْ]*د\s+في\s+(?:الملف|الأوراق|الوقائع|المستندات)", "........................");
        return text;
    }

    public static string BlankUnknown(string text) => Regex.Replace(text,
        @"(?:لم\s+[يَُِّْ]*(?:تم\s+تحديد[هها]*|ح[َُِّْ]*د[َُِّْ]*د|ذكر|رد)|غير\s+(?:محدد|معلوم|متوفر|متاح|مذكور))[ة]?(?:\s+في\s+(?:الملف|الأوراق|الوقائع|المستندات))?(?=[\s،.؛<)\]]|$)", "........................");
}
