using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Lawyer.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class SchedulePlanPrices : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "NextPrice",
                table: "Subscriptions",
                type: "decimal(18,2)",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "NextYearlyPrice",
                table: "Subscriptions",
                type: "decimal(18,2)",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "PriceChangeDay",
                table: "Subscriptions",
                type: "date",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "NextPrice",
                table: "Subscriptions");

            migrationBuilder.DropColumn(
                name: "NextYearlyPrice",
                table: "Subscriptions");

            migrationBuilder.DropColumn(
                name: "PriceChangeDay",
                table: "Subscriptions");
        }
    }
}
