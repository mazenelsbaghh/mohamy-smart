using Lawyer.Application.Dtos.PreparingStatementOfClaims;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace Lawyer.Application.Services.Workflows;

public static class ClaimDraft
{
    public static string? Build(StatementOfClaimsSummaryDto summary, string source,
        bool includeReferences = true, Func<string, string>? correct = null)
    {
        var parties = summary.Step2Output!.Parties;
        var plaintiff = parties.FirstOrDefault(p => Regex.IsMatch(p.Role, "مدع[يى]") && !p.Role.Contains("عليه")) ?? parties.FirstOrDefault();
        var defendant = parties.FirstOrDefault(p => p != plaintiff && p.Role.Contains("عليه")) ?? parties.FirstOrDefault(p => p != plaintiff);
        if (plaintiff == null || defendant == null || new[] { plaintiff, defendant }.Any(p =>
                string.IsNullOrWhiteSpace(p.Name) || (Regex.IsMatch(source, "شركة|مؤسسة|جمعية") &&
                (!source.Contains(p.Name) || (Regex.IsMatch(p.Type, "individual|طبيعي", RegexOptions.IgnoreCase) && source.Contains("شركة " + p.Name))))))
            return null;

        var html = new StringBuilder("<div dir=\"rtl\" style=\"line-height:1.9;text-align:justify\">");
        void Line(string? text, bool title = false, bool reference = false, string? suffix = null)
        {
            if (string.IsNullOrWhiteSpace(text)) return;
            var value = ReviewedFacts.CleanDocument(text.Trim());
            if (!reference && correct != null) value = correct(value);
            if (string.IsNullOrWhiteSpace(value)) return;
            if (!string.IsNullOrWhiteSpace(suffix)) value += " " + ReviewedFacts.CleanDocument(suffix.Trim());
            html.Append(title ? "<p style=\"text-align:center;font-weight:bold\">" : "<p>")
                .Append(WebUtility.HtmlEncode(value)).Append("</p>");
        }
        static string Known(string? text) => string.IsNullOrWhiteSpace(text) || Regex.IsMatch(text, "غير (محدد|معروف|متوفر|مذكور)|لم (يرد|يحدد)|وصف أولي") ? "........................" : ReviewedFacts.BlankUnknown(text);
        var type = summary.Step1Output!;
        var subject = new[] { type.CaseSubType, type.CaseMainType, summary.Step3Output!.SubjectTitle }.FirstOrDefault(s => !string.IsNullOrWhiteSpace(s));
        var court = Known(type.CourtType);
        Line("صحيفة " + Regex.Replace(subject ?? "دعوى", @"[(\[]?وصف أولي[)\]]?", ""), true);
        Line("إنه في يوم ........ الموافق .... / .... / ........ الساعة ........");
        Line("بناءً على طلب / " + plaintiff.Name);
        Line("العنوان / " + Known(plaintiff.Address));
        Line("ومحله المختار مكتب الأستاذ / ........................ المحامي.");
        Line($"أنا ........................ محضر {court} قد انتقلت في تاريخه إلى حيث إقامة");
        Line("المعلن إليه / " + defendant.Name);
        Line("ويعلن في / " + Known(defendant.Address));
        Line("مخاطبًا مع / ........................");
        Line("وأعلنته بالآتي", true);
        var narrative = summary.Step4Output?.FactsNarrative;
        if (string.IsNullOrWhiteSpace(narrative)) narrative = summary.Step3Output.SubjectFullText;
        foreach (var line in narrative.Split('\n')) Line(line);
        if (includeReferences)
        {
            Line("السند القانوني", true, reference: true);
            foreach (var item in summary.Step5Output!.LegalTexts)
            {
                Line($"{item.LawName} · المادة {item.ArticleNumber} — {item.ArticleText}", reference: true);
                Line(item.ApplicationNotes, reference: true);
            }
            if (summary.Step5Output.CassationRulings.Count > 0) 
                Line(summary.Step5Output.CassationRulings.All(r => string.IsNullOrWhiteSpace(r.Court) || r.Court.Contains("النقض")) ? "أحكام محكمة النقض" : "أحكام قضائية", true, reference: true);
            foreach (var ruling in summary.Step5Output.CassationRulings)
            {
                Line($"{ruling.Court} · {(ruling.Court?.Contains("الدستورية") == true ? "القضية" : "الطعن")} رقم {ruling.AppealNumber} لسنة {ruling.JudicialYear} · {ruling.SessionDate}", reference: true);
                Line(ruling.RulingText, reference: true);
                Line(ruling.ApplicationNotes, reference: true);
            }
        }
        Line("بناء عليه", true);
        Line($"أنا المحضر سالف الذكر قد انتقلت إلى حيث إقامة المعلن إليه وسلمته صورة من هذه الصحيفة للعلم بما جاء بها ونفاذ مفعولها قانونًا، وكلفته بالحضور أمام {court} بجلستها التي ستنعقد علنًا في الساعة ........ يوم ........ الموافق .... / .... / ........ لسماع الحكم بالطلبات التالية");
        var requests = summary.Step6Output!;
        var seen = new HashSet<string>();
        foreach (var (group, label) in new[] { (requests.PrincipalRequests, "أصلية"), (requests.SubsidiaryRequests, "احتياطية"), (requests.ProceduralRequests, "إجرائية") })
            foreach (var item in group)
                if (seen.Add(item.RequestText.Trim())) Line($"{seen.Count}- ({label}) {item.RequestText}", suffix: includeReferences ? item.LegalReference : null);
        Line("ولأجل العلم /");
        return html.Append("</div>").ToString();
    }
}
