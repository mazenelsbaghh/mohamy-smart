using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Lawyer.Infrastructure.Persistence.Configuration;

internal sealed class CaseSourceDocumentConfiguration : IEntityTypeConfiguration<CaseSourceDocument>
{
    public void Configure(EntityTypeBuilder<CaseSourceDocument> builder)
    {
        builder.ToTable("CaseSourceDocuments");
        builder.Property(x => x.Title).HasMaxLength(220);
        builder.Property(x => x.FileType).HasMaxLength(24);
        builder.Property(x => x.SourceType).HasMaxLength(24);
        builder.Property(x => x.ContentType).HasMaxLength(100);
        builder.HasOne(x => x.Case).WithMany().HasForeignKey(x => x.CaseId);
        builder.HasIndex(x => new { x.CaseId, x.CreatedAtUtc });
    }
}

internal sealed class OfficeContractTemplateConfiguration : IEntityTypeConfiguration<OfficeContractTemplate>
{
    public void Configure(EntityTypeBuilder<OfficeContractTemplate> builder)
    {
        builder.ToTable("OfficeContractTemplates");
        builder.Property(x => x.Title).HasMaxLength(160);
        builder.Property(x => x.ContractTypeCode).HasMaxLength(100);
        builder.Property(x => x.Clauses).HasMaxLength(3000);
        builder.HasOne(x => x.Lawyer).WithMany().HasForeignKey(x => x.LawyerId);
        builder.HasIndex(x => new { x.LawyerId, x.Title });
    }
}
