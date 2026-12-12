namespace Lawyer.Application.Dtos.Documents;

public record ReviewedDocumentDto(string Title, string FileType, string Text, int? PageNumber, int? TotalPages, string? PreviewJpeg);
