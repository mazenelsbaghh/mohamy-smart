using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Lawyer.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class WorkflowReview : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "AttemptsFailed",
                table: "WorkflowExecutions",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "Decisions",
                table: "WorkflowExecutions",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "EmailRequested",
                table: "WorkflowExecutions",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "EmailSent",
                table: "WorkflowExecutions",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "FinishedAt",
                table: "WorkflowExecutions",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ParallelInput",
                table: "WorkflowExecutions",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ParallelJobId",
                table: "WorkflowExecutions",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Report",
                table: "WorkflowExecutions",
                type: "nvarchar(max)",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "StartedAt",
                table: "WorkflowExecutions",
                type: "datetime2",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AttemptsFailed",
                table: "WorkflowExecutions");

            migrationBuilder.DropColumn(
                name: "Decisions",
                table: "WorkflowExecutions");

            migrationBuilder.DropColumn(
                name: "EmailRequested",
                table: "WorkflowExecutions");

            migrationBuilder.DropColumn(
                name: "EmailSent",
                table: "WorkflowExecutions");

            migrationBuilder.DropColumn(
                name: "FinishedAt",
                table: "WorkflowExecutions");

            migrationBuilder.DropColumn(
                name: "ParallelInput",
                table: "WorkflowExecutions");

            migrationBuilder.DropColumn(
                name: "ParallelJobId",
                table: "WorkflowExecutions");

            migrationBuilder.DropColumn(
                name: "Report",
                table: "WorkflowExecutions");

            migrationBuilder.DropColumn(
                name: "StartedAt",
                table: "WorkflowExecutions");
        }
    }
}
