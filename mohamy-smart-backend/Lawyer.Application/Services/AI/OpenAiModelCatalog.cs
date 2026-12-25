using Lawyer.Application.Common.Interface;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Lawyer.Application.Services.AI;

public interface IOpenAiKeyProtector
{
    string Protect(string key);
    string Unprotect(string protectedKey);
}

public sealed record OpenAiStatus(bool Configured, DateTimeOffset? RefreshedAt, string[] Models);

public sealed class OpenAiModelCatalog(IApplicationDbContext db, IHttpClientFactory clients,
    IConfiguration configuration, IOpenAiKeyProtector protector, ILogger<OpenAiModelCatalog> logger)
{
    private string? EnvironmentKey
    {
        get
        {
            var key = configuration["OpenAI:ApiKey"]?.Trim();
            return ValidKey(key) ? key : null;
        }
    }

    private static bool ValidKey(string? key) => key is { Length: >= 10 and <= 512 }
        && !key.Contains("YOUR_", StringComparison.OrdinalIgnoreCase)
        && key.All(c => c is >= '!' and <= '~');

    private string? ResolveKey(OpenAiSettings? settings)
    {
        if (settings?.ProtectedApiKey == null) return EnvironmentKey;
        try { return protector.Unprotect(settings.ProtectedApiKey); }
        catch (CryptographicException)
        {
            logger.LogWarning("Cannot decrypt OpenAI configuration. Check the Data Protection key ring.");
            return null;
        }
    }

    private Task<OpenAiSettings?> ReadAsync(CancellationToken ct) => db.OpenAiSettings.AsNoTracking()
        .SingleOrDefaultAsync(x => x.Id == OpenAiSettings.SharedId, ct);

    internal async Task<string?> KeyAsync(CancellationToken ct) => ResolveKey(await ReadAsync(ct));

    public async Task<OpenAiStatus> StatusAsync(CancellationToken ct)
    {
        var row = await ReadAsync(ct);
        var configured = ResolveKey(row) != null;
        return new(configured, row?.RefreshedAt, configured && row != null
            ? JsonSerializer.Deserialize<string[]>(row.ModelsJson) ?? [] : []);
    }

    public async Task<Result<OpenAiStatus>> RefreshAsync(string? replacement, CancellationToken ct)
    {
        var row = await db.OpenAiSettings.SingleOrDefaultAsync(x => x.Id == OpenAiSettings.SharedId, ct);
        var key = replacement == null ? ResolveKey(row) : replacement.Trim();
        if (!ValidKey(key))
            return Result<OpenAiStatus>.Error(HttpStatusCode.BadRequest, "أدخل مفتاح OpenAI صالحًا.");

        string[] models;
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(20));
            using var request = new HttpRequestMessage(HttpMethod.Get, "https://api.openai.com/v1/models");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            using var client = clients.CreateClient("OpenAI");
            using var response = await client.SendAsync(request, timeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                var message = response.StatusCode switch
                {
                    HttpStatusCode.Unauthorized => "رفضت OpenAI المفتاح. تحقّق منه وحاول مرة أخرى.",
                    HttpStatusCode.Forbidden => "المفتاح لا يسمح بقراءة قائمة النماذج. راجع صلاحياته في OpenAI.",
                    HttpStatusCode.TooManyRequests => "تجاوزت حد طلبات OpenAI. حاول لاحقًا.",
                    _ => "تعذّر جلب النماذج من OpenAI. حاول لاحقًا."
                };
                return Result<OpenAiStatus>.Error(HttpStatusCode.UnprocessableEntity, message);
            }
            models = ParseModels(await response.Content.ReadAsStringAsync(timeout.Token));
            if (models.Length == 0)
                return Result<OpenAiStatus>.Error(HttpStatusCode.UnprocessableEntity, "لم يُرجع الحساب نماذج نصية مناسبة للمراحل.");
        }
        catch (Exception ex) when (!ct.IsCancellationRequested && ex is HttpRequestException or OperationCanceledException or JsonException or InvalidOperationException)
        {
            return Result<OpenAiStatus>.Error(HttpStatusCode.UnprocessableEntity, "تعذّر تحديث نماذج OpenAI. حاول مرة أخرى.");
        }

        // Only replace the working key and catalog together after a successful discovery.
        if (row == null)
        {
            row = new OpenAiSettings();
            db.OpenAiSettings.Add(row);
        }
        if (replacement != null) row.ProtectedApiKey = protector.Protect(key!);
        row.ModelsJson = JsonSerializer.Serialize(models);
        row.RefreshedAt = DateTimeOffset.UtcNow;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException)
        {
            return Result<OpenAiStatus>.Error(HttpStatusCode.Conflict, "تغيّرت الإعدادات. أعد تحميل الصفحة وحاول مرة أخرى.");
        }
        return Result<OpenAiStatus>.Success(new OpenAiStatus(true, row.RefreshedAt, models));
    }

    // The models endpoint does not advertise supported endpoints. Limit this picker to text families.
    public static bool IsTextModel(string? id) => id is { Length: <= 50 } and not "o1-mini" &&
        Regex.IsMatch(id, @"^(?:gpt-(?:4o|4\.1|[5-9][0-9]*(?:\.[0-9]+)?)|o[1-9][0-9]*)(?:-[a-z0-9.]+)*\z") &&
        !Regex.IsMatch(id, @"-(?:audio|realtime|image|tts|transcribe|search|codex|chat|instruct|deep-research|cyber|rosalind|healthcare|preview|computer-use)(?:-|$)");

    private static string[] ParseModels(string json)
    {
        using var document = JsonDocument.Parse(json);
        if (!document.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Array)
            throw new JsonException();
        var available = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var entry in data.EnumerateArray())
        {
            if (!entry.TryGetProperty("id", out var value) || value.ValueKind != JsonValueKind.String) continue;
            var id = value.GetString()!;
            if (!IsTextModel(id)) continue;
            if (entry.TryGetProperty("shutdown_date", out var stop) && stop.ValueKind == JsonValueKind.String &&
                DateOnly.TryParseExact(stop.GetString(), "yyyy-MM-dd", out var date) && date <= DateOnly.FromDateTime(DateTime.UtcNow)) continue;
            var created = entry.TryGetProperty("created", out var time) && time.ValueKind == JsonValueKind.Number &&
                time.TryGetInt64(out var timestamp) ? timestamp : 0;
            available[id] = Math.Max(created, available.GetValueOrDefault(id));
        }
        return available.OrderByDescending(x => x.Value).ThenBy(x => x.Key, StringComparer.Ordinal).Select(x => x.Key).ToArray();
    }
}
