using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Lawyer.Application.Services.Knowledge;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Lawyer.Controllers;

// Reading the law library. It holds public texts only, so nothing here depends on the office.
[ApiController]
[Route("api/v1/office/library")]
[Authorize(Roles = "Lawyer")]
public class LibraryController(LegalKnowledge library, ILogger<LibraryController> log) : ControllerBase
{
    [HttpGet]
    public Task<IActionResult> Find([FromQuery, StringLength(120)] string? q, CancellationToken ct) =>
        List(string.IsNullOrWhiteSpace(q) ? null : new { find = q }, ct);

    [HttpGet("shelf")]
    public Task<IActionResult> Shelf(CancellationToken ct) => List(new { shelf = true }, ct);

    [HttpGet("laws")]
    public Task<IActionResult> Laws([FromQuery, StringLength(120)] string? q, [FromQuery, StringLength(20)] string? kind,
        [FromQuery, Range(0, 100000)] int start, CancellationToken ct) => Open(new { every = "laws", find = q, kind, start }, ct);

    [HttpGet("rulings")]
    public Task<IActionResult> Rulings([FromQuery, StringLength(120)] string? q, [FromQuery, StringLength(40)] string? court,
        [FromQuery, StringLength(20)] string? branch, [FromQuery, Range(1900, 2100)] int? year, [FromQuery, Range(0, 100000)] int start, CancellationToken ct) =>
        Open(new { every = "rulings", find = q, court, branch, year, start }, ct);

    [HttpGet("laws/{id}")]
    public Task<IActionResult> Law([StringLength(80)] string id, [FromQuery, StringLength(40)] string? item,
        [FromQuery, Range(0, 100000)] int start, CancellationToken ct) => Open(new { law = id, item, start }, ct);

    [HttpGet("rulings/{id:int}")]
    public Task<IActionResult> Ruling(int id, CancellationToken ct) => Open(new { ruling = id }, ct);

    // The sources of what a workflow step or a document cites. The text is read here and never stored.
    [HttpPost("cited")]
    public Task<IActionResult> Cited([FromBody] CitedText request, CancellationToken ct) =>
        List(string.IsNullOrWhiteSpace(request.Text) ? null : new { cited = request.Text }, ct);

    public record CitedText([property: StringLength(400_000)] string? Text);

    // "on" tells the page to hide the library where it is not installed.
    private async Task<IActionResult> List(object? request, CancellationToken ct)
    {
        if (!library.Enabled || request == null) return Ok(new { data = new { on = library.Enabled, items = Array.Empty<object>() } });
        return await Read(request, items => Ok(new { data = new { on = true, items } }), ct);
    }

    private async Task<IActionResult> Open(object request, CancellationToken ct) => !library.Enabled ? NotFound()
        : await Read(request, data => data.ValueKind == JsonValueKind.Null ? NotFound() : Ok(new { data }), ct);

    private async Task<IActionResult> Read(object request, Func<JsonElement, IActionResult> answer, CancellationToken ct)
    {
        try { return answer(await library.BrowseAsync(request, ct)); }
        catch (Exception error) when (!ct.IsCancellationRequested)
        {
            log.LogError(error, "Law library could not be read");
            return StatusCode(503, new { message = "تعذّر فتح المكتبة القانونية. حاول مرة أخرى." });
        }
    }
}
