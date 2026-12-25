using Lawyer.Application.Common;
using Lawyer.Application.IServices;
using Lawyer.Application.Services;
using Lawyer.Controllers.Base;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Text;

namespace Lawyer.Controllers;

[Route("api/v1/[controller]")]
[ApiController]
[Authorize(Roles = "Lawyer")]
public class DocumentsController(
    IDocumentWorkspaceService documentService,
    ILawyerIdResolver lawyerResolver,
    IUserContextProvider userContextProvider) : AppControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetDocuments(
        [FromQuery] Guid? caseId, [FromQuery] string state = "", [FromQuery] int pageNumber = 1,
        [FromQuery] int pageSize = 10, CancellationToken ct = default)
    {
        var lawyer = await lawyerResolver.ResolveAsync(userContextProvider.GetCurrentContext(), null, ct);
        if (!lawyer.Succeeded) return CreateResponse(lawyer);
        return CreateResponse(await documentService.GetDocumentsAsync(lawyer.Data, caseId, state, pageNumber, pageSize, ct));
    }

    public sealed record DocumentSearch(string Term, int Page = 1);

    // Keep search text out of request URLs.
    [HttpPost("case/{caseId:guid}/search")]
    public async Task<IActionResult> Search(Guid caseId, [FromBody] DocumentSearch input, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(input.Term) || input.Term.Length > 160)
            return BadRequest("اكتب عبارة بحث حتى ١٦٠ حرفًا.");
        var lawyer = await lawyerResolver.ResolveAsync(userContextProvider.GetCurrentContext(), null, ct);
        if (!lawyer.Succeeded) return CreateResponse(lawyer);
        return CreateResponse(await documentService.GetDocumentsAsync(lawyer.Data, caseId, "", input.Page, 20, ct, input.Term));
    }

    [HttpPost("case/{caseId:guid}")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(DocumentWorkspaceService.MaxUploadBytes + 16_384)]
    public async Task<IActionResult> Attach(Guid caseId, IFormFile file, CancellationToken cancellationToken)
    {
        var lawyer = await lawyerResolver.ResolveAsync(userContextProvider.GetCurrentContext(), null, cancellationToken);
        if (!lawyer.Succeeded) return CreateResponse(lawyer);
        if (file.Length is 0 or > DocumentWorkspaceService.MaxUploadBytes)
            return BadRequest("حجم المستند المسموح به حتى ٢٠ م.ب.");
        using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, cancellationToken);
        return CreateResponse(await documentService.AttachFileAsync(lawyer.Data, caseId, file.FileName, buffer.ToArray(), cancellationToken));
    }

    [HttpGet("{id:guid}/content")]
    public async Task<IActionResult> GetContent(Guid id, CancellationToken cancellationToken, [FromQuery] string? format = null)
    {
        var lawyer = await lawyerResolver.ResolveAsync(userContextProvider.GetCurrentContext(), null, cancellationToken);
        if (!lawyer.Succeeded) return CreateResponse(lawyer);
        var doc = await documentService.GetDocumentAsync(lawyer.Data, id, cancellationToken);
        if (doc == null) return NotFound();
        var readReviewedText = string.Equals(format, "text", StringComparison.OrdinalIgnoreCase);
        if (readReviewedText && string.IsNullOrWhiteSpace(doc.ReviewedText)) return NotFound();
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers.XContentTypeOptions = "nosniff";
        if (!readReviewedText && doc.Content is { } bytes && doc.ContentType is { } mediaType)
        {
            var name = doc.SourceType == "ocr"
                ? Path.GetFileNameWithoutExtension(doc.Title) + (doc.PageNumber.HasValue ? $"-{doc.PageNumber}" : "") + ".jpg"
                : doc.Title;
            return File(bytes, mediaType, name);
        }
        return File(Encoding.UTF8.GetBytes(doc.ReviewedText ?? ""), "text/plain; charset=utf-8", Path.ChangeExtension(doc.Title, ".txt"));
    }
}
