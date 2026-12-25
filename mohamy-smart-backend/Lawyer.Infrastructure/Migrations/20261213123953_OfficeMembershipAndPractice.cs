using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Lawyer.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class OfficeMembershipAndPractice : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Product",
                table: "Subscriptions",
                type: "nvarchar(12)",
                maxLength: 12,
                nullable: false,
                defaultValue: "AI");

            migrationBuilder.AddColumn<Guid>(
                name: "CaseId",
                table: "OfficeCashEntries",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Channel",
                table: "OfficeCashEntries",
                type: "nvarchar(12)",
                maxLength: 12,
                nullable: false,
                defaultValue: "Cash");

            migrationBuilder.AddColumn<string>(
                name: "VoidReason",
                table: "OfficeCashEntries",
                type: "nvarchar(240)",
                maxLength: 240,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsDeadline",
                table: "LawyerTasks",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "CaseId",
                table: "ClientTransactions",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Category",
                table: "ClientTransactions",
                type: "nvarchar(12)",
                maxLength: 12,
                nullable: false,
                defaultValue: "General");

            migrationBuilder.AddColumn<string>(
                name: "Channel",
                table: "ClientTransactions",
                type: "nvarchar(12)",
                maxLength: 12,
                nullable: false,
                defaultValue: "Cash");

            migrationBuilder.AddColumn<string>(
                name: "VoidReason",
                table: "ClientTransactions",
                type: "nvarchar(240)",
                maxLength: 240,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Outcome",
                table: "AgendaItems",
                type: "nvarchar(1200)",
                maxLength: 1200,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "CashCounts",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Created = table.Column<DateTime>(type: "datetime2", nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Updated = table.Column<DateTime>(type: "datetime2", nullable: false),
                    UpdatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false),
                    LawyerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Day = table.Column<DateOnly>(type: "date", nullable: false),
                    Expected = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Actual = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Notes = table.Column<string>(type: "nvarchar(240)", maxLength: 240, nullable: false),
                    IsActive = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CashCounts", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "OfficePolicies",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false),
                    RequireSubscription = table.Column<bool>(type: "bit", nullable: false),
                    Version = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OfficePolicies", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_CashCounts_LawyerId_Day",
                table: "CashCounts",
                columns: new[] { "LawyerId", "Day" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CashCounts");

            migrationBuilder.DropTable(
                name: "OfficePolicies");

            migrationBuilder.DropColumn(
                name: "Product",
                table: "Subscriptions");

            migrationBuilder.DropColumn(
                name: "CaseId",
                table: "OfficeCashEntries");

            migrationBuilder.DropColumn(
                name: "Channel",
                table: "OfficeCashEntries");

            migrationBuilder.DropColumn(
                name: "VoidReason",
                table: "OfficeCashEntries");

            migrationBuilder.DropColumn(
                name: "IsDeadline",
                table: "LawyerTasks");

            migrationBuilder.DropColumn(
                name: "CaseId",
                table: "ClientTransactions");

            migrationBuilder.DropColumn(
                name: "Category",
                table: "ClientTransactions");

            migrationBuilder.DropColumn(
                name: "Channel",
                table: "ClientTransactions");

            migrationBuilder.DropColumn(
                name: "VoidReason",
                table: "ClientTransactions");

            migrationBuilder.DropColumn(
                name: "Outcome",
                table: "AgendaItems");
        }
    }
}
