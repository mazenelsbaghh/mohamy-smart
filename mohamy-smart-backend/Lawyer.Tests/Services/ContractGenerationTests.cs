using System.Net;
using Lawyer.Application.Common;
using Lawyer.Application.Dtos.Contracts;
using Lawyer.Application.IServices;
using Lawyer.Application.IServices.AI;
using Lawyer.Application.Services;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Tests.Helpers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

namespace Lawyer.Tests.Services;

public class ContractGenerationTests : IDisposable
{
    private const string Complete = """
        === عنوان_العقد ===
        عقد إيجار
        === افتتاحية_وأطراف ===
        الطرف الأول والطرف الثاني
        === البند_التمهيدي ===
        تمهيد
        === بنود_العقد ===
        البند الأول
        === التوقيعات ===
        توقيع الطرفين
        """;
    private static readonly string Partial = Complete.Replace("=== بنود_العقد ===\nالبند الأول\n", "");
    private readonly AiTestOffice _office = new();
    private readonly string _root = Path.Combine(Path.GetTempPath(), $"contracts-{Guid.NewGuid():N}");

    public ContractGenerationTests()
    {
        var folder = Path.Combine(_root, "wwwroot", "prompts", "legal-contracts");
        Directory.CreateDirectory(folder);
        File.WriteAllText(Path.Combine(folder, "legal-contract-draft.txt"), "صياغة {INPUT_DETAILS} {CUSTOM_CLAUSES}");
        File.WriteAllText(Path.Combine(folder, "contract-step1-analysis.txt"), "تحليل {INPUT_DETAILS}");
        File.WriteAllText(Path.Combine(folder, "contract-step3-review.txt"), "مراجعة {STEP2_DRAFT}");
    }

    public void Dispose()
    {
        _office.Dispose();
        Directory.Delete(_root, recursive: true);
    }

    private LegalContractService Sut(AppDbContext db) => new(AiTestOffice.Unit(db), _office.Providers.Object, Mock.Of<IAiUsageTrackingService>(),
        new ConfigurationBuilder().Build(), NullLogger<LegalContractService>.Instance, new PromptTemplateCache(_root), new AiPointAccountingService(db));

    private Task<Result<LegalContractDetailsDto>> CreateAsync(CancellationToken ct = default) => Sut(_office.Open()).CreateLegalContractAsync(
        _office.LawyerId, _office.UserId, new() { ClientId = _office.ClientId, ContractTypeCode = "lease", Details = "تفاصيل سرية للعقد", CustomClauses = "بند خاص" }, ct);

    [Fact]
    public async Task A_complete_contract_costs_one_point()
    {
        _office.Answer("تحليل", Complete);

        var result = await CreateAsync();

        result.Succeeded.Should().BeTrue();
        result.Data!.IncompleteSections.Should().BeEmpty();
        await _office.ShouldHaveUsedAsync(1, charges: 1);
        var details = await Sut(_office.Open()).GetLegalContractDetailsAsync(_office.LawyerId, result.Data.ContractId, default);
        details.Data!.IncompleteSections.Should().BeEmpty();
        await _office.ShouldHaveUsedAsync(1, charges: 1);
        foreach (var call in _office.Provider.Invocations)
        {
            ((string)call.Arguments[0]).Should().NotContain("تفاصيل سرية");
            ((string)call.Arguments[1]).Should().NotBeEmpty();
        }
        ((string)_office.Provider.Invocations[1].Arguments[1]).Should().Contain("تفاصيل سرية للعقد").And.Contain("بند خاص");
    }

    [Fact]
    public async Task A_contract_that_never_passes_validation_is_named_incomplete_and_free()
    {
        _office.Answer("تحليل", Partial);

        var result = await CreateAsync();

        result.Data!.IncompleteSections.Should().Equal("بنود العقد");
        (await Sut(_office.Open()).GetLegalContractDetailsAsync(_office.LawyerId, result.Data.ContractId, default))
            .Data!.IncompleteSections.Should().Equal("بنود العقد");
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    [Fact]
    public async Task A_failed_generation_is_marked_failed_and_free()
    {
        _office.Provider.Setup(x => x.SendChatCompletionAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<AIRequestOptions>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new HttpRequestException("network"));

        (await CreateAsync()).Succeeded.Should().BeFalse();

        (await _office.Open().Set<LegalContract>().SingleAsync()).Status.Should().Be(LegalContractStatus.Failed);
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    [Fact]
    public async Task No_points_means_no_provider_call()
    {
        for (var i = 0; i < 10; i++) await _office.SubmitHeldJobAsync(AiStepType.FactAnalysis);

        (await CreateAsync()).StatusCode.Should().Be(HttpStatusCode.PaymentRequired);

        _office.Provider.Invocations.Should().BeEmpty();
        (await _office.Open().Set<LegalContract>().CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task A_closed_browser_does_not_stop_the_draft_and_a_repeat_is_refused_while_it_runs()
    {
        using var browser = new CancellationTokenSource();
        Result<LegalContractDetailsDto>? repeat = null;
        var calls = 0;
        _office.Provider.Setup(x => x.SendChatCompletionAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<AIRequestOptions>(), It.IsAny<CancellationToken>()))
            .Returns<string, string, AIRequestOptions, CancellationToken>(async (_, _, _, ct) =>
            {
                if (calls++ == 0)
                {
                    browser.Cancel();
                    repeat = await CreateAsync();
                }
                ct.ThrowIfCancellationRequested();
                return AiTestOffice.Reply(Complete);
            });

        var result = await CreateAsync(browser.Token);

        result.Succeeded.Should().BeTrue();
        repeat!.StatusCode.Should().Be(HttpStatusCode.Conflict);
        await _office.ShouldHaveUsedAsync(1, charges: 1);
    }

    [Theory]
    [InlineData(31, LegalContractStatus.Failed)]
    [InlineData(5, LegalContractStatus.DraftingRequested)]
    public async Task A_draft_left_by_a_restart_becomes_failed_when_listed(int minutes, LegalContractStatus expected)
    {
        var db = _office.Open();
        db.Add(new LegalContract { Id = Guid.NewGuid(), LawyerId = _office.LawyerId, ClientId = _office.ClientId, ContractTypeCode = "lease",
            ContractTypeName = "عقد", InputDetails = "س", ModelIdentifier = "m", Status = LegalContractStatus.DraftingRequested, CreatedAtUtc = DateTime.UtcNow.AddMinutes(-minutes) });
        await db.SaveChangesAsync();

        (await Sut(_office.Open()).GetLegalContractsAsync(_office.LawyerId, 1, 10, default)).Succeeded.Should().BeTrue();

        (await _office.Open().Set<LegalContract>().SingleAsync()).Status.Should().Be(expected);
    }
}
