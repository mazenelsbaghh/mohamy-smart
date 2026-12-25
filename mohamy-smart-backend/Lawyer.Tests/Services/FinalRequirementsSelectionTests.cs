using System.Net;
using System.Text.Json;
using FluentAssertions;
using Lawyer.Application.Dtos.SmartAnalysis;
using Lawyer.Application.IServices;
using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services.SmartAnalysis;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Infrastructure.Persistence.Repositories;
using Lawyer.Tests.Helpers;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;

namespace Lawyer.Tests.Services;

public class FinalRequirementsSelectionTests
{
    [Theory]
    [InlineData("chosen", HttpStatusCode.OK)]
    [InlineData("legacy", HttpStatusCode.OK)]
    [InlineData("foreign", HttpStatusCode.BadRequest)]
    [InlineData("empty", HttpStatusCode.BadRequest)]
    public async Task Final_requirements_use_the_case_defenses_selected_by_the_lawyer(string selection, HttpStatusCode expectedStatus)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString())
            .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning)).Options;
        await using var db = new AppDbContext(options);
        var lawyerId = Guid.NewGuid();
        var caseType = new CaseType { Id = 1, Title = "مدني" };
        var record = new Case { Id = Guid.NewGuid(), LawyerId = lawyerId, Title = "قضية تجربة", CaseType = caseType };
        var otherRecord = new Case { Id = Guid.NewGuid(), LawyerId = lawyerId, Title = "قضية ثانية", CaseType = caseType };
        var included = new Defense { Id = Guid.NewGuid(), Case = record, Type = DefenseType.Substantive, DefenseTitle = "الدفع المختار" };
        var excluded = new Defense { Id = Guid.NewGuid(), Case = record, Type = DefenseType.Formal, DefenseTitle = "الدفع المستبعد" };
        var foreign = new Defense { Id = Guid.NewGuid(), Case = otherRecord, Type = DefenseType.Formal, DefenseTitle = "دفع من قضية ثانية" };
        db.AddRange(included, excluded, foreign, new FactAnalysis
        {
            Case = record, LegalFactsSummaryJson = "[]", DefendantsPositionsJson = "[]", EvidenceMapJson = "[]",
            LegalAndTechnicalReviewPointsJson = "[]", PotentialLegalCharacterizationJson = "{}",
        });
        await db.SaveChangesAsync();

        string? prompt = null;
        var provider = new Mock<IAIProvider>();
        provider.Setup(api => api.SendChatCompletionAsync(It.IsAny<string>(), It.IsAny<string>(),
                It.IsAny<AIRequestOptions>(), It.IsAny<CancellationToken>()))
            .Callback<string, string, AIRequestOptions, CancellationToken>((_, userPrompt, _, _) => prompt = userPrompt)
            .ReturnsAsync(Result<AIResponse>.Success(new AIResponse(
                """{"finalPrayers":[{"requestLevel":"أصلي","requestText":"طلب تجريبي"}]}""", null)));
        var factory = new Mock<IAIProviderFactory>();
        factory.Setup(api => api.GetProvider()).Returns(provider.Object);
        factory.Setup(api => api.GetModelForStepAsync(AiStepType.FinalRequirements)).ReturnsAsync("test-model");
        var access = new Mock<ICaseAccessValidator>();
        access.Setup(check => check.ValidateAsync(record.Id, lawyerId.ToString(), false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<bool>.Success(data: true));
        var prompts = new Mock<IPromptService>();
        prompts.Setup(files => files.GetPromptIfExistsAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync("تعليمات الطلبات الختامية");
        var service = new DefenseService(new UnitOfWork(db, MockUserManager.Create().Object),
            NullLogger<DefenseService>.Instance, factory.Object, access.Object, Mock.Of<IAiUsageTrackingService>(), prompts.Object);
        var request = new FinalRequirementsRequestDto
        {
            CaseId = record.Id,
            SelectedDefenses = selection switch
            {
                "chosen" => [new() { Id = included.Id, DefenseTitle = "عنوان قديم" },
                    new() { Type = "Evidentiary", DefenseTitle = "دفع مستعاد" }],
                "foreign" => [new() { Id = included.Id }, new() { Id = foreign.Id }],
                "empty" => [],
                _ => null,
            },
        };

        var result = await service.GenerateFinalRequirementsAsync(request, lawyerId.ToString(), default);

        result.StatusCode.Should().Be(expectedStatus);
        if (expectedStatus != HttpStatusCode.OK)
        {
            prompt.Should().BeNull();
            db.FinalPrayers.Should().BeEmpty();
            return;
        }

        prompt.Should().Contain(included.DefenseTitle, Exactly.Once());
        using var promptDefenses = JsonDocument.Parse(prompt!.Split("\n\nDefenses:\n").Last());
        var defenseTitles = promptDefenses.RootElement.EnumerateObject().SelectMany(group => group.Value.EnumerateArray())
            .Select(defense => defense.GetProperty("defenseTitle").GetString());
        defenseTitles.Should().BeEquivalentTo(selection == "chosen"
            ? new[] { included.DefenseTitle, "دفع مستعاد" }
            : new[] { included.DefenseTitle, excluded.DefenseTitle });
        (await db.FinalPrayers.SingleAsync()).CaseId.Should().Be(record.Id);
    }
}
