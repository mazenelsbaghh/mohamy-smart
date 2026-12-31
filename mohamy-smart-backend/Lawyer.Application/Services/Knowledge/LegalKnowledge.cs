using System.Diagnostics;
using System.Text;
using System.Text.Json;
using Lawyer.Core.Enum;
using Microsoft.Extensions.Configuration;

namespace Lawyer.Application.Services.Knowledge;

public record MethodCard(string Kind, string Title, string Link, string Note);
public record LegalSource(string Id, string Kind, string Title, string Link, string Body, string Number,
    string? Year = null, string? Day = null, string? Branch = null, string? Proof = null, string? History = null,
    string? Level = null, string? Note = null, string? Court = null, string? Place = null)
{
    public bool IsLaw => Kind == "تشريع";
    // Older readers return only checked text and send no level.
    public bool Verbatim => IsLaw || Level is null or "quote";
    // Readers that hold cassation rulings only send no court.
    public string CourtName => string.IsNullOrWhiteSpace(Court) ? "محكمة النقض" : Court;
    public bool IsCassation => CourtName == "محكمة النقض";
    public string Reference => IsLaw
        ? Level == "fragment" ? $"{Title}، {Number}" : $"{Title}، المادة {Number}"
        : CourtName switch
        {
            "محكمة النقض" => $"{$"نقض {Branch}".Trim()}، الطعن رقم {Number} لسنة {Year} ق، جلسة {Day}، {Title}",
            "المحكمة الدستورية العليا" => $"{Court}، {$"القضية رقم {Number} لسنة {Year} ق {Branch}".Trim()}، جلسة {Day}، {Title}",
            _ => $"{Court}، الطعن رقم {Number} لسنة {Year} ق، جلسة {Day}، {Title}"
        };
    // A summary or an unchecked extract must never look like the court's literal words.
    public string Text => Verbatim ? Body : $"مفاد منشور ({Note ?? "غير مقابل بالأصل"}): {Body}";
    // Output objects without a court field name any court other than cassation inside the text.
    public string TextWithCourt => IsCassation ? Text : $"{CourtName}: {Text}";
    public string Bound => Verbatim ? $"«{Body}» ({Reference})" : $"{Text} ({Reference}، يراجع على أصل الحكم)";
}

public record EvidencePacket(string Branch, MethodCard[] Cards, LegalSource[] Sources, string[] Warnings);

public interface ILegalKnowledge
{
    Task<EvidencePacket> RetrieveAsync(AiStepType step, string text, DateOnly? asOf, CancellationToken ct);
}

// Short-lived local reader. Case data goes to stdin only. Never inherit provider keys or connection strings.
public sealed class LegalKnowledge(IConfiguration config) : ILegalKnowledge
{
    // One at a time: each retrieval loads the model, and a small server cannot hold two.
    private static readonly SemaphoreSlim Slots = new(1);
    // Searching must not wait behind a long retrieval.
    private static readonly SemaphoreSlim BrowseSlots = new(4);
    public bool Enabled => config.GetValue<bool>("LegalKnowledge:Enabled");
    private string Location(string key) => config["LegalKnowledge:" + key] is { Length: > 0 } path && Path.IsPathFullyQualified(path)
        ? path : throw new InvalidOperationException("Missing local knowledge path: " + key);

    public async Task<EvidencePacket> RetrieveAsync(AiStepType step, string text, DateOnly? asOf, CancellationToken ct) =>
        JsonSerializer.Deserialize<EvidencePacket>(
            await ReadAsync(Location("Reader"), new { step = step.ToString(), text, asOf, laws = step == AiStepType.Chat ? 10 : 6 }, 35, Slots, ct), JsonSerializerOptions.Web)
            ?? throw new InvalidDataException("Empty retrieval response");

    // Search and reading for the lawyer. The reader sits beside the retrieval script and needs no model.
    public async Task<JsonElement> BrowseAsync(object request, CancellationToken ct) =>
        JsonSerializer.Deserialize<JsonElement>(
            await ReadAsync(Path.Combine(Path.GetDirectoryName(Location("Reader"))!, "browse.py"), request, 8, BrowseSlots, ct));

    private async Task<string> ReadAsync(string script, object request, int seconds, SemaphoreSlim slots, CancellationToken ct)
    {
        var start = new ProcessStartInfo(Location("Python"))
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = Encoding.UTF8,
            UseShellExecute = false,
            CreateNoWindow = true,
            ArgumentList = { "-I", "-B", "-X", "utf8", script, Location("Data") }
        };
        start.Environment.Clear();
        start.Environment["OMP_NUM_THREADS"] = "1";
        start.Environment["OPENBLAS_NUM_THREADS"] = "1";
        start.Environment["TOKENIZERS_PARALLELISM"] = "false";
        // Defenses are analysed in parallel, so waiting for a turn must not use up the reader's own time.
        if (!await slots.WaitAsync(TimeSpan.FromMinutes(3), ct)) throw new TimeoutException("Local retrieval is busy");
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(seconds));
            var token = timeout.Token;
            using var process = Process.Start(start) ?? throw new InvalidOperationException("Local retrieval unavailable");
            using var registration = token.Register(() => { if (!process.HasExited) process.Kill(true); });
            var output = process.StandardOutput.ReadToEndAsync(token);
            var errors = process.StandardError.ReadToEndAsync(token);
            await process.StandardInput.WriteLineAsync(JsonSerializer.Serialize(request).AsMemory(), token);
            process.StandardInput.Close();
            await process.WaitForExitAsync(token);
            await errors;
            var data = await output;
            if (process.ExitCode != 0) throw new InvalidDataException("Local retrieval failed");
            return data;
        }
        finally { slots.Release(); }
    }
}
