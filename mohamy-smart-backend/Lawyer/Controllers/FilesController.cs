using System.Linq.Expressions;
using Lawyer.Application.Common;
using Lawyer.Application.Common.Interface;
using Lawyer.Application.IServices;
using Lawyer.Controllers.Base;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Controllers;

/// <summary>Client files are private: only the lawyer who owns the record, or an admin, can open them.</summary>
[Route("api/v1")]
[Authorize]
public class FilesController(AppDbContext db, IFileUploadService files, ILawyerIdResolver lawyers, IUserContextProvider users) : AppControllerBase
{
    private static readonly FileExtensionContentTypeProvider ContentTypes = new();

    [HttpGet("client-documents/{id:guid}/download")]
    public Task<IActionResult> ClientDocument(Guid id, CancellationToken ct) =>
        SendAsync(db.ClientFiles.Where(f => f.Id == id), f => f.Client.LawyerId, f => f.FilePath, f => f.FileName, ct);

    [HttpGet("document-receipts/{id:guid}/download")]
    public Task<IActionResult> Receipt(Guid id, CancellationToken ct) =>
        SendAsync(db.DocumentHandoffs.Where(d => d.Id == id), d => d.Client.LawyerId, d => d.ReceiptFilePath, null, ct);

    [HttpGet("process-server-papers/{id:guid}/attachment")]
    public Task<IActionResult> ProcessServerPaper(Guid id, CancellationToken ct) =>
        SendAsync(db.ProcessServerPapers.Where(p => p.Id == id), p => p.LawyerId, p => p.AttachmentUrl, null, ct);

    private async Task<IActionResult> SendAsync<T>(IQueryable<T> record, Expression<Func<T, Guid>> owner,
        Expression<Func<T, string?>> storedPath, Expression<Func<T, string?>>? name, CancellationToken ct) where T : class
    {
        var user = users.GetCurrentContext();
        if (!user.IsAdmin)
        {
            var lawyer = await lawyers.ResolveAsync(user, null, ct);
            if (!lawyer.Succeeded) return CreateResponse(lawyer);
            // Another lawyer's file is reported as missing rather than forbidden.
            if (!await record.Select(owner).AnyAsync(id => id == lawyer.Data, ct)) return NotFound();
        }

        var stored = await record.Select(storedPath).FirstOrDefaultAsync(ct);
        if (files.FindStoredFile(stored) is not { } path) return NotFound();

        var fileName = (name == null ? null : await record.Select(name).FirstOrDefaultAsync(ct)) ?? DisplayName(path);
        if (!ContentTypes.TryGetContentType(path, out var contentType)) contentType = "application/octet-stream";
        Response.Headers.CacheControl = "private, no-store";
        var inline = contentType == "application/pdf" || contentType.StartsWith("image/");
        if (!inline) return PhysicalFile(path, contentType, fileName);

        var disposition = new Microsoft.Net.Http.Headers.ContentDispositionHeaderValue("inline");
        disposition.SetHttpFileName(fileName);
        Response.Headers.ContentDisposition = disposition.ToString();
        return PhysicalFile(path, contentType, enableRangeProcessing: true);
    }

    // Stored names are "{guid}_{original name}".
    private static string DisplayName(string path)
    {
        var name = Path.GetFileName(path);
        return name.Length > 37 && name[36] == '_' ? name[37..] : name;
    }
}
