using System.Linq.Expressions;
using FluentAssertions;
using Lawyer.Application.Common;
using Lawyer.Application.Dtos.AiPoints;
using Lawyer.Application.Dtos.Case;
using Lawyer.Application.IServices;
using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Moq;
using Xunit;

namespace Lawyer.Tests.Services;

public class ClarifyFactsServiceTests
{
    private const string SelectedFact = "تسلّم الموكل الخطاب";
    private const string UnselectedFact = "واقعة من ملف آخر";

    [Theory]
    [InlineData("{\"questions\":[\"هل يوجد عقد؟\"]}", true, 1, null, true)]
    [InlineData("{\"questions\":[]}", true, 0, null, true)]
    [InlineData("{}", false, 0, null, true)]
    [InlineData("{\"questions\":[{}]}", false, 0, null, true)]
    [InlineData("{\"questions\":[]}", true, 0, SelectedFact, true)]
    [InlineData("{\"questions\":[]}", false, 0, "واقعة غير محفوظة", false)]
    public async Task EvaluateFactsGapsAsync_UsesTheRequestedFactsAndChargesOnlyForValidResponses(
        string json, bool successful, int count, string? selectedFact, bool invokesProvider)
    {
        var root = Path.Combine(Path.GetTempPath(), $"clarify-{Guid.NewGuid():N}");
        var promptsDir = Path.Combine(root, "wwwroot", "prompts", "Global");
        Directory.CreateDirectory(promptsDir);
        await File.WriteAllTextAsync(Path.Combine(promptsDir, "clarify-facts.txt"), "راجع الوقائع: {case_data}");

        var caseId = Guid.NewGuid();
        var lawyerId = Guid.NewGuid();
        var userId = Guid.NewGuid().ToString();
        var caseEntity = new Case
        {
            Id = caseId,
            LawyerId = lawyerId,
            CaseType = new CaseType { Id = 1, Title = "مدني" },
            Facts = "تسلّم الموكل\nالخطاب\n\n" + UnselectedFact,
            Description = UnselectedFact,
            ClientName = "المدعي",
            ApponentName = "المدعى عليه"
        };

        var caseRepo = new Mock<IGenericRepository<Case>>();
        caseRepo.Setup(x => x.FirstOrDefaultAsync(
                It.IsAny<Expression<Func<Case, bool>>>(),
                It.IsAny<CancellationToken>(),
                It.IsAny<Expression<Func<Case, object>>[]>()))
            .ReturnsAsync(caseEntity);

        var unitOfWork = new Mock<IUnitOfWork>();
        unitOfWork.Setup(x => x.Repository<Case>()).Returns(caseRepo.Object);

        var access = new Mock<ICaseAccessValidator>();
        access.Setup(x => x.ValidateAsync(caseId, userId, false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new Result<bool>
            {
                Data = true,
                Succeeded = true,
                StatusCode = System.Net.HttpStatusCode.OK
            });

        string? providerPrompt = null;
        string? systemPrompt = null;
        var aiProvider = new Mock<IAIProvider>();
        aiProvider.Setup(x => x.SendChatCompletionAsync(
                It.IsAny<string>(),
                It.IsAny<string>(),
                It.Is<AIRequestOptions>(o => o.MaxTokens == AIRequestOptions.GeminiMaxOutputTokens),
                It.IsAny<CancellationToken>()))
            .Callback<string, string, AIRequestOptions, CancellationToken>((system, input, _, _) => (systemPrompt, providerPrompt) = (system, input))
            .ReturnsAsync(Result<AIResponse>.Success(new AIResponse(
                json,
                new AIUsageMetadata(10, 20, 30))));

        var aiFactory = new Mock<IAIProviderFactory>();
        aiFactory.Setup(x => x.GetProvider()).Returns(aiProvider.Object);
        aiFactory.Setup(x => x.GetModelForStepAsync(AiStepType.ClarifyFacts)).ReturnsAsync("gemini-3.5-flash");

        var pointAccounting = new Mock<IAiPointAccountingService>();
        pointAccounting.Setup(x => x.ResolvePointCost(AiStepType.ClarifyFacts)).Returns(1);
        pointAccounting.Setup(x => x.ChargeSuccessfulDirectActionAsync(
                lawyerId,
                AiStepType.ClarifyFacts,
                1,
                caseId,
                "clarify-facts",
                null,
                It.IsAny<string>(),
                It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result<AiPointBalanceDto>.Success(new AiPointBalanceDto(10, 1, 0, 9, true, "ok")));

        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                [WebHostDefaults.ContentRootKey] = root
            })
            .Build();

        try
        {
            var sut = new ClarifyFactsService(
                unitOfWork.Object,
                Mock.Of<ILogger<ClarifyFactsService>>(),
                aiFactory.Object,
                config,
                access.Object,
                Mock.Of<IAiUsageTrackingService>(),
                pointAccounting.Object,
                new PromptTemplateCache(root));

            var result = await sut.EvaluateFactsGapsAsync(new ClarifyFactsRequestDto
            {
                CaseId = caseId,
                SelectedFacts = selectedFact == null ? null : new List<string> { selectedFact }
            }, userId, CancellationToken.None);

            result.Succeeded.Should().Be(successful);
            if (successful) result.Data!.Questions.Should().HaveCount(count);
            if (!invokesProvider)
            {
                providerPrompt.Should().BeNull();
                result.StatusCode.Should().Be(System.Net.HttpStatusCode.Conflict);
            }
            else if (selectedFact != null)
            {
                providerPrompt.Should().Contain(selectedFact).And.NotContain(UnselectedFact);
            }
            else
            {
                providerPrompt.Should().Contain(UnselectedFact);
            }
            // Case text is input and never becomes a system instruction.
            if (invokesProvider)
                systemPrompt.Should().StartWith("راجع الوقائع").And.NotContain(SelectedFact).And.NotContain(UnselectedFact)
                    .And.NotContain("المدعى عليه").And.NotContain("{case_data}");
            pointAccounting.Verify(x => x.ChargeSuccessfulDirectActionAsync(
                lawyerId,
                AiStepType.ClarifyFacts,
                1,
                caseId,
                "clarify-facts",
                null,
                It.IsAny<string>(),
                It.IsAny<CancellationToken>()), successful ? Times.Once() : Times.Never());
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }
}
