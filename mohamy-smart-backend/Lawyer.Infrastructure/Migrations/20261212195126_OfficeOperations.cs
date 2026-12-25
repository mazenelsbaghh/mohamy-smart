using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Lawyer.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class OfficeOperations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateOnly>(
                name: "FollowUpDate",
                table: "ProcessServerPapers",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "ReminderEndDate",
                table: "PowerOfAttorneys",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "CaseId",
                table: "LawyerTasks",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "CompletedAt",
                table: "LawyerTasks",
                type: "datetimeoffset",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "OfficeActivities",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ActorId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    OccurredAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    RecordId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Resource = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Operation = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Label = table.Column<string>(type: "nvarchar(180)", maxLength: 180, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OfficeActivities", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_OfficeActivities_ActorId_OccurredAt",
                table: "OfficeActivities",
                columns: new[] { "ActorId", "OccurredAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "OfficeActivities");

            migrationBuilder.DropColumn(
                name: "FollowUpDate",
                table: "ProcessServerPapers");

            migrationBuilder.DropColumn(
                name: "ReminderEndDate",
                table: "PowerOfAttorneys");

            migrationBuilder.DropColumn(
                name: "CaseId",
                table: "LawyerTasks");

            migrationBuilder.DropColumn(
                name: "CompletedAt",
                table: "LawyerTasks");
        }
    }
}
