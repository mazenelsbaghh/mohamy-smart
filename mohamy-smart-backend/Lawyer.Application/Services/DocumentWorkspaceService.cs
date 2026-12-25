using Lawyer.Application.Dtos.Documents;
using Lawyer.Application.IServices;
using Lawyer.Core.Common;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using System.Net;
using System.Security.Cryptography;
using System.Text;

namespace Lawyer.Application.Services;

public class DocumentWorkspaceService(IUnitOfWork unitOfWork) : IDocumentWorkspaceService
{
    public const int MaxUploadBytes = 20 * 1024 * 1024;

    private IQueryable<CaseSourceDocument> OwnedDocuments(Guid lawyerId) =>
        unitOfWork.Repository<CaseSourceDocument>().AsQueryable().Where(doc => doc.Case.LawyerId == lawyerId);

    public async Task<Result<PagedResponse<DocumentRecordDto>>> GetDocumentsAsync(
        Guid lawyerId, Guid? caseId, string state, int pageNumber, int pageSize, CancellationToken cancellationToken, string? search = null)
    {
        pageNumber = Math.Clamp(pageNumber, 1, 1_000_000);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = OwnedDocuments(lawyerId);
        if (caseId.HasValue) query = query.Where(doc => doc.CaseId == caseId.Value);
        if (!string.IsNullOrWhiteSpace(state) && !state.Equals("available", StringComparison.OrdinalIgnoreCase))
            query = query.Where(_ => false);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(doc => doc.Title.Contains(term) ||
                (doc.ReviewedText != null && doc.ReviewedText.Contains(term)));
        }
        var count = await query.CountAsync(cancellationToken);
        var items = await query.OrderByDescending(doc => doc.CreatedAtUtc).ThenBy(doc => doc.PageNumber).ThenBy(doc => doc.Id)
            .Skip((pageNumber - 1) * pageSize).Take(pageSize)
            .Select(doc => new DocumentRecordDto
            {
                DocumentId = doc.Id,
                CaseId = doc.CaseId,
                Title = doc.Title,
                SourceType = doc.SourceType,
                FileType = doc.FileType,
                CreatedAt = doc.CreatedAtUtc,
                PageNumber = doc.PageNumber,
                TotalPages = doc.TotalPages,
                HasFile = doc.ContentType != null,
                ExtractedTextSnippet = doc.ReviewedText == null ? "" :
                    doc.ReviewedText.Length > 240 ? doc.ReviewedText.Substring(0, 240) : doc.ReviewedText,
                AvailabilityState = "available",
            }).ToListAsync(cancellationToken);
        foreach (var doc in items)
        {
            doc.PreviewUrl = $"/api/v1/Documents/{doc.DocumentId}/content";
            doc.DownloadUrl = doc.PreviewUrl;
        }
        return Result<PagedResponse<DocumentRecordDto>>.Success(new PagedResponse<DocumentRecordDto>(items, pageNumber, pageSize, count));
    }

    public Task<CaseSourceDocument?> GetDocumentAsync(Guid lawyerId, Guid id, CancellationToken cancellationToken) =>
        OwnedDocuments(lawyerId).FirstOrDefaultAsync(doc => doc.Id == id, cancellationToken);

    public async Task<Result<Guid>> AttachFileAsync(
        Guid lawyerId, Guid caseId, string fileName, byte[] content, CancellationToken cancellationToken)
    {
        var caseExists = await unitOfWork.Repository<Case>().AnyAsync(
            item => item.Id == caseId && item.LawyerId == lawyerId, cancellationToken);
        if (!caseExists) return Result<Guid>.Error(HttpStatusCode.NotFound, "القضية غير موجودة.");

        var safeName = Path.GetFileName(fileName.Replace('\\', '/')).Trim();
        var ext = Path.GetExtension(safeName).ToLowerInvariant();
        var descriptor = ext switch
        {
            ".jpg" or ".jpeg" when IsJpeg(content) => ("image", "image/jpeg"),
            ".png" when content.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) => ("image", "image/png"),
            ".pdf" when content.AsSpan().StartsWith("%PDF-"u8) => ("pdf", "application/pdf"),
            ".docx" when content.AsSpan().StartsWith("PK\x03\x04"u8) => ("word", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
            _ => default,
        };
        if (safeName.Length is 0 or > 220 || content.Length > MaxUploadBytes || descriptor.Item2 == null)
            return Result<Guid>.Error(HttpStatusCode.BadRequest, "اختر صورة JPG أو PNG أو ملف PDF أو Word حتى ٢٠ م.ب.");

        var id = ContentId(caseId, "upload", safeName, SHA256.HashData(content));
        var repo = unitOfWork.Repository<CaseSourceDocument>();
        if (!await repo.AnyAsync(doc => doc.Id == id, cancellationToken))
        {
            await repo.AddAsync(new CaseSourceDocument
            {
                Id = id, CaseId = caseId, Title = safeName, FileType = descriptor.Item1, ContentType = descriptor.Item2,
                Content = content, SourceType = "upload",
            });
            try { await unitOfWork.SaveChangesAsync(cancellationToken); }
            catch (DbUpdateException)
            {
                if (!await repo.AnyAsync(doc => doc.Id == id, cancellationToken)) throw;
            }
        }
        return Result<Guid>.Success(id);
    }

    internal static bool ValidReviewedDocuments(IReadOnlyList<ReviewedDocumentDto>? docs) =>
        docs == null || (docs.Count <= 90 && docs.All(doc => doc != null &&
            !string.IsNullOrWhiteSpace(doc.Title) && doc.Title.Length <= 220 &&
            doc.FileType is "image" or "pdf-page" or "word" &&
            !string.IsNullOrWhiteSpace(doc.Text) && doc.Text.Length <= 60_000 &&
            (doc.PreviewJpeg?.Length ?? 0) <= 500_000) &&
            docs.Sum(doc => (long)(doc.PreviewJpeg?.Length ?? 0)) <= 11_000_000);

    internal static async Task AddReviewedDocumentsAsync(
        IUnitOfWork unitOfWork, Guid caseId, IReadOnlyList<ReviewedDocumentDto> docs, CancellationToken cancellationToken)
    {
        var unique = docs.GroupBy(doc => ContentId(caseId, "ocr", doc.Title,
            SHA256.HashData(Encoding.UTF8.GetBytes($"{doc.FileType}:{doc.PageNumber}:{doc.Text}:{doc.PreviewJpeg}"))));
        var repository = unitOfWork.Repository<CaseSourceDocument>();
        var ids = unique.Select(group => group.Key).ToArray();
        var existing = await repository.AsQueryable().Where(item => ids.Contains(item.Id))
            .Select(item => item.Id).ToListAsync(cancellationToken);
        foreach (var group in unique.Where(group => !existing.Contains(group.Key)))
        {
            var doc = group.First();
            byte[]? content = null;
            if (doc.PreviewJpeg is { Length: > 0 } base64)
            {
                var buffer = new byte[base64.Length];
                if (Convert.TryFromBase64String(base64, buffer, out var written) && IsJpeg(buffer.AsSpan(0, written)))
                    content = buffer.AsSpan(0, written).ToArray();
            }
            await repository.AddAsync(new CaseSourceDocument
            {
                Id = group.Key, CaseId = caseId, Title = doc.Title, FileType = doc.FileType,
                SourceType = "ocr", ReviewedText = doc.Text, Content = content,
                ContentType = content == null ? null : "image/jpeg", PageNumber = doc.PageNumber, TotalPages = doc.TotalPages,
            });
        }
    }

    private static bool IsJpeg(ReadOnlySpan<byte> bytes) => bytes.StartsWith(new byte[] { 0xFF, 0xD8, 0xFF });

    private static Guid ContentId(Guid caseId, string source, string name, byte[] hash)
    {
        var key = Encoding.UTF8.GetBytes($"{caseId}:{source}:{name}:{Convert.ToHexString(hash)}");
        return new Guid(SHA256.HashData(key).AsSpan(0, 16));
    }
}
