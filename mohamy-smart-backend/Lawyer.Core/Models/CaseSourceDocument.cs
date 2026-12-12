namespace Lawyer.Core.Models;

public class CaseSourceDocument
{
    public Guid Id { get; set; }
    public Guid CaseId { get; set; }
    public Case Case { get; set; } = null!;
    public string Title { get; set; } = string.Empty;
    public string FileType { get; set; } = string.Empty;
    public string SourceType { get; set; } = string.Empty;
    public string? ReviewedText { get; set; }
    public byte[]? Content { get; set; }
    public string? ContentType { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public int? PageNumber { get; set; }
    public int? TotalPages { get; set; }
}
