using Lawyer.Application.Dtos.InternalRegulations;
using Lawyer.Application.IServices;
using Lawyer.Application.Services;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Infrastructure.Persistence.Repositories;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Lawyer.Tests.Services;

public class InternalRegulationServiceTests : IDisposable
{
    private readonly AppDbContext _dbContext;

    public InternalRegulationServiceTests()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"InternalRegulationServiceTests-{Guid.NewGuid()}")
            .Options;

        _dbContext = new AppDbContext(options);
    }

    [Theory]
    [InlineData("123/2026")]
    [InlineData("١٢٣/٢٠٢٦")]
    [InlineData("۱۲۳/۲۰۲۶")]
    public async Task GetAllAsync_RegulationNumberMatchesAcrossDigitFormats(string search)
    {
        var lawyerId = Guid.NewGuid();
        const string originalNumber = "١۲3/٢٠2۶";
        var match = new InternalRegulation
        {
            LawyerId = lawyerId,
            Title = "لائحة تنظيم العمل",
            RegulationNumber = originalNumber,
            Content = "نص اللائحة",
            IsActive = true
        };
        _dbContext.InternalRegulations.AddRange(match,
            new InternalRegulation
            {
                LawyerId = lawyerId,
                Title = "لائحة مؤرشفة",
                RegulationNumber = originalNumber,
                Content = "نص اللائحة",
                IsActive = false
            },
            new InternalRegulation
            {
                LawyerId = Guid.NewGuid(),
                Title = "لائحة مكتب آخر",
                RegulationNumber = originalNumber,
                Content = "نص اللائحة",
                IsActive = true
            });
        await _dbContext.SaveChangesAsync();

        var result = await CreateInternalRegulationService().GetAllAsync(
            lawyerId, search, false, 1, 1, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data!.TotalRecords.Should().Be(1);
        var regulation = result.Data.Data.Should().ContainSingle().Which;
        regulation.Id.Should().Be(match.Id);
        regulation.RegulationNumber.Should().Be(originalNumber);
    }

    [Fact]
    public async Task GetByIdAsync_RegulationOwnedByDifferentLawyer_ReturnsNotFound()
    {
        var ownerLawyerId = Guid.NewGuid();
        var otherLawyerId = Guid.NewGuid();
        var regulationId = Guid.NewGuid();

        _dbContext.InternalRegulations.Add(new InternalRegulation
        {
            Id = regulationId,
            LawyerId = ownerLawyerId,
            Title = "لائحة داخلية",
            Content = "نص اللائحة",
            IsActive = true
        });
        await _dbContext.SaveChangesAsync();

        var sut = CreateInternalRegulationService();

        var result = await sut.GetByIdAsync(regulationId, otherLawyerId, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task UpdateCaseInternalRegulationsAsync_DuplicateIds_CreatesSingleCaseLink()
    {
        var lawyerId = Guid.NewGuid();
        var caseId = Guid.NewGuid();
        var regulationId = Guid.NewGuid();

        _dbContext.Cases.Add(new Case
        {
            Id = caseId,
            LawyerId = lawyerId,
            Title = "قضية مدنية",
            Number = "1",
            CaseTypeId = 1,
            ClientName = "موكل",
            Facts = "وقائع",
            LegalClaims = "طلبات"
        });
        _dbContext.InternalRegulations.Add(new InternalRegulation
        {
            Id = regulationId,
            LawyerId = lawyerId,
            Title = "اللائحة الداخلية",
            Content = "نص اللائحة الداخلية",
            IsActive = true
        });
        await _dbContext.SaveChangesAsync();

        var sut = CreateCaseService();

        var result = await sut.UpdateCaseInternalRegulationsAsync(
            caseId,
            new UpdateCaseInternalRegulationsDto
            {
                InternalRegulationIds = new List<Guid> { regulationId, regulationId }
            },
            lawyerId,
            true,
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        _dbContext.CaseInternalRegulations.Count(x => x.CaseId == caseId && x.InternalRegulationId == regulationId)
            .Should().Be(1);
        _dbContext.Cases.Single(x => x.Id == caseId).InternalRegulationsContext
            .Should().Contain("اللائحة الداخلية");
    }

    [Fact]
    public async Task CreateFromOcrAsync_GoogleVisionPages_SavesPagesUnderRegulationTitle()
    {
        var lawyerId = Guid.NewGuid();
        var ocrService = new Mock<ICaseOcrService>();
        ocrService
            .Setup(x => x.ExtractTextFromImagesAsync(
                It.IsAny<List<IFormFile>>(),
                lawyerId.ToString(),
                It.IsAny<CancellationToken>(),
                true))
            .ReturnsAsync(Result<List<string>>.Success(new List<string>
            {
                "مادة 1\nالنص الأول",
                "مادة 2\nالنص الثاني"
            }));

        var sut = CreateInternalRegulationService(ocrService.Object);

        var result = await sut.CreateFromOcrAsync(new CreateInternalRegulationFromOcrDto
        {
            Title = "لائحة الشركة",
            Files = new List<IFormFile> { Mock.Of<IFormFile>() }
        }, lawyerId, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data!.Title.Should().Be("لائحة الشركة");
        result.Data.Content.Should().Contain("لائحة الشركة - صفحة 1");
        result.Data.Content.Should().Contain("مادة 1");
        result.Data.Content.Should().Contain("لائحة الشركة - صفحة 2");
        result.Data.Content.Should().Contain("مادة 2");
        _dbContext.InternalRegulations.Single().Content.Should().Be(result.Data.Content);
    }

    private InternalRegulationService CreateInternalRegulationService(ICaseOcrService? ocrService = null)
    {
        return new InternalRegulationService(
            CreateUnitOfWork(),
            ocrService ?? new Mock<ICaseOcrService>().Object,
            new Mock<ILogger<InternalRegulationService>>().Object);
    }

    private CaseService CreateCaseService()
    {
        return new CaseService(
            CreateUnitOfWork(),
            new Mock<ILogger<CaseService>>().Object);
    }

    private UnitOfWork CreateUnitOfWork()
    {
        return new UnitOfWork(_dbContext, CreateUserManager());
    }

    private static UserManager<ApplicationUser> CreateUserManager()
    {
        var store = new Mock<IUserStore<ApplicationUser>>();
        return new Mock<UserManager<ApplicationUser>>(
            store.Object, null!, null!, null!, null!, null!, null!, null!, null!).Object;
    }

    public void Dispose()
    {
        _dbContext.Database.EnsureDeleted();
        _dbContext.Dispose();
    }
}
