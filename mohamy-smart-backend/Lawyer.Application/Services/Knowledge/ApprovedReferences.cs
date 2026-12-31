using System.Text.RegularExpressions;

namespace Lawyer.Application.Services.Knowledge;

/// <summary>The article and case numbers cited in approved text, to tell a repeated reference from an invented one.</summary>
internal sealed class ApprovedReferences
{
    private static readonly Regex Field = new(
        @"""(?:article_?(?:number|no)|appeal_?number|judicial_?year|session_?date|case_?(?:number|no))""\s*:\s*""(?<n>[^""]*)""", RegexOptions.IgnoreCase);
    private static readonly Regex Hearing = new(@"(?<n>\d+)\s+لسنة\s+\d+\s+ق\b|جلسة\s+(?<n>[\d/\-. ]+)");
    private readonly HashSet<string> numbers;
    private readonly bool citesRuling;

    public ApprovedReferences(string approved, EvidencePacket packet)
    {
        // A stage result may arrive as raw JSON with its Arabic letters escaped.
        var text = LibraryAnswer.Digits(Regex.Replace(approved, @"\\u([0-9A-Fa-f]{4})", m => ((char)Convert.ToInt32(m.Groups[1].Value, 16)).ToString()));
        numbers = new[] { Field, Hearing, LibraryAnswer.Cited }.SelectMany(r => r.Matches(text)).SelectMany(m => Read(m.Groups["n"].Value))
            .Concat(packet.Sources.SelectMany(s => Read(LibraryAnswer.Digits($"{s.Number} {s.Day}")))).ToHashSet();
        citesRuling = packet.Sources.Any(s => !s.IsLaw) || Hearing.IsMatch(text) || text.Contains("النقض") ||
            Regex.IsMatch(text, @"""appeal_?number""\s*:\s*""[^""]*\d", RegexOptions.IgnoreCase);
    }

    public bool Misses(string prose, Regex reference)
    {
        var text = LibraryAnswer.Digits(prose);
        foreach (Match m in reference.Matches(text))
        {
            var digit = Regex.Match(m.Value, @"\d");
            var at = m.Index + digit.Index;
            // The previous match ended inside this number and has already read all of it.
            if (digit.Success && at > 0 && char.IsDigit(text[at - 1])) continue;
            // Words such as "the Court of Cassation held" need a ruling behind them.
            if (!digit.Success) { if (!citesRuling && Regex.IsMatch(m.Value, "محكم|النقض")) return true; }
            else if (!Read(Regex.Match(text[at..], @"^\d+").Value).All(numbers.Contains)) return true;
        }
        return LibraryAnswer.Cited.Matches(text).SelectMany(m => Read(m.Groups["n"].Value)).Any(n => !numbers.Contains(n));
    }

    private static IEnumerable<string> Read(string text) => LibraryAnswer.Numbers(text).Select(n => n.TrimStart('0'));
}
