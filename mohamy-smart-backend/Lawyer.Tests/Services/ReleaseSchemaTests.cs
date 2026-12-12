using Lawyer.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Lawyer.Tests.Services;

public class ReleaseSchemaTests
{
    [Fact]
    public void SqlServerMigrationChain_CoversCurrentOfficeSchema()
    {
        using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlServer("Server=localhost;Database=OfflineSchemaCheck;Integrated Security=True").Options);
        db.Database.HasPendingModelChanges().Should().BeFalse();
        var script = db.GetService<IMigrator>().GenerateScript(options: MigrationsSqlGenerationOptions.Idempotent);
        script.Should().Contain("CREATE TABLE [CaseSourceDocuments]")
            .And.Contain("CREATE TABLE [OfficeContractTemplates]");
    }
}
