using Lawyer.Core.Enum;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Application.Dtos.Case;
using Lawyer.Application.Services;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Logging;

namespace Lawyer.Tests.Services;

public class CaseServiceTests
{
    private readonly Mock<IUnitOfWork> _unitOfWorkMock;
    private readonly Mock<ILogger<CaseService>> _loggerMock;
    private readonly CaseService _service;

    public CaseServiceTests()
    {
        _unitOfWorkMock = new Mock<IUnitOfWork>();
        _loggerMock = new Mock<ILogger<CaseService>>();
        var caseInternalRegulationRepoMock = new Mock<IGenericRepository<CaseInternalRegulation>>();
        caseInternalRegulationRepoMock
            .Setup(r => r.AsQueryable())
            .Returns(new List<CaseInternalRegulation>().AsQueryable());
        SetupRepository(caseInternalRegulationRepoMock);
        _service = new CaseService(_unitOfWorkMock.Object, _loggerMock.Object);
    }

    private void SetupRepository<T>(Mock<IGenericRepository<T>> repoMock) where T : class
    {
        _unitOfWorkMock.Setup(u => u.Repository<T>()).Returns(repoMock.Object);
    }

    [Fact]
    public async Task Linking_a_regulation_preserves_existing_links_and_is_idempotent()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new AppDbContext(options);
        var owner = Guid.NewGuid();
        var caseRecord = new Case { LawyerId = owner, Title = "قضية" };
        var existing = new InternalRegulation { LawyerId = owner, Title = "اللائحة السابقة", Content = "النص السابق" };
        var archived = new InternalRegulation { LawyerId = owner, Title = "لائحة مؤرشفة", IsActive = false };
        var added = new InternalRegulation { LawyerId = owner, Title = "اللائحة الجديدة", Content = "النص الجديد" };
        var foreign = new InternalRegulation { LawyerId = Guid.NewGuid(), Title = "لائحة مكتب آخر" };
        db.AddRange(caseRecord, existing, archived, added, foreign);
        db.AddRange(
            new CaseInternalRegulation { CaseId = caseRecord.Id, InternalRegulationId = existing.Id },
            new CaseInternalRegulation { CaseId = caseRecord.Id, InternalRegulationId = archived.Id });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        _unitOfWorkMock.Setup(u => u.Repository<Case>()).Returns(new GenericRepository<Case>(db));
        _unitOfWorkMock.Setup(u => u.Repository<InternalRegulation>()).Returns(new GenericRepository<InternalRegulation>(db));
        _unitOfWorkMock.Setup(u => u.Repository<CaseInternalRegulation>()).Returns(new GenericRepository<CaseInternalRegulation>(db));
        _unitOfWorkMock.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken token) => db.SaveChangesAsync(token));

        (await _service.LinkInternalRegulationAsync(caseRecord.Id, added.Id, foreign.LawyerId, default)).Succeeded.Should().BeFalse();
        (await _service.LinkInternalRegulationAsync(caseRecord.Id, foreign.Id, owner, default)).Succeeded.Should().BeFalse();
        (await _service.LinkInternalRegulationAsync(caseRecord.Id, archived.Id, owner, default)).Succeeded.Should().BeFalse();
        (await _service.LinkInternalRegulationAsync(caseRecord.Id, added.Id, owner, default)).Succeeded.Should().BeTrue();
        (await _service.LinkInternalRegulationAsync(caseRecord.Id, added.Id, owner, default)).Succeeded.Should().BeTrue();

        var links = await db.Set<CaseInternalRegulation>().Select(link => link.InternalRegulationId).ToListAsync();
        links.Should().BeEquivalentTo(new[] { existing.Id, archived.Id, added.Id });
        var stored = await db.Set<Case>().AsNoTracking().SingleAsync();
        stored.InternalRegulationsContext.Should().Contain(existing.Content).And.Contain(added.Content).And.NotContain(archived.Title);
    }

    [Fact]
    public async Task Status_filter_is_applied_before_counting_and_paginating_search_results()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new AppDbContext(options);
        var owner = Guid.NewGuid();
        var type = new CaseType { Title = "مدني" };
        db.AddRange(new Case { Title = "أحمد", LawyerId = owner, CaseType = type, Status = CaseStatus.Open, IsActive = true },
            new Case { Title = "أحمد", LawyerId = owner, CaseType = type, Status = CaseStatus.Closed, IsActive = true },
            new Case { Title = "أحمد", LawyerId = Guid.NewGuid(), CaseType = type, Status = CaseStatus.Closed, IsActive = true });
        await db.SaveChangesAsync();
        _unitOfWorkMock.Setup(u => u.Repository<Case>()).Returns(new GenericRepository<Case>(db));
        var page = await _service.GetAllAsync(1, 1, owner, true, "أحمد", default, CaseStatus.Closed);
        page.Data!.TotalRecords.Should().Be(1);
        page.Data.Data.Single().Status.Should().Be(CaseStatus.Closed);
    }

    [Theory]
    [InlineData("")]
    [InlineData("وقائع سابقة")]
    public async Task AppendFacts_PreservesTheOriginalCaseWhenRetried(string existingFacts)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new AppDbContext(options);
        var original = new Case { Id = Guid.NewGuid(), LawyerId = Guid.NewGuid(), Title = "قضية", Facts = existingFacts };
        db.Add(original);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        _unitOfWorkMock.Setup(u => u.Repository<Case>()).Returns(new GenericRepository<Case>(db));
        _unitOfWorkMock.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken token) => db.SaveChangesAsync(token));

        var unauthorized = await _service.AppendFactsAsync(original.Id, "نص آخر", Guid.NewGuid(), default);
        unauthorized.Succeeded.Should().BeFalse();
        var empty = await _service.AppendFactsAsync(original.Id, " ", original.LawyerId, default);
        empty.Succeeded.Should().BeFalse();
        for (var attempt = 0; attempt < 2; attempt++)
        {
            var saved = await _service.AppendFactsAsync(original.Id, "واقعة جديدة", original.LawyerId, default);
            saved.Succeeded.Should().BeTrue();
            db.ChangeTracker.Clear();
        }

        var stored = await db.Set<Case>().SingleAsync();
        stored.Facts.Should().Be(existingFacts == "" ? "واقعة جديدة" : existingFacts + "\n\nواقعة جديدة");
        stored.Title.Should().Be(original.Title);
    }

    [Fact]
    public async Task ReplaceFacts_preserves_newer_facts_and_case_metadata()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new AppDbContext(options);
        const string reviewedFacts = "وقائع راجعها المحامي";
        const string latestFacts = reviewedFacts + "\n\nواقعة أضيفت بعد بدء المراجعة";
        const string updatedFacts = latestFacts + "\n\nتوضيح من المحامي";
        var record = new Case
        {
            LawyerId = Guid.NewGuid(), Title = "عنوان القضية", Number = "104",
            Court = "محكمة القاهرة", ClientName = "أحمد حسن", LegalClaims = "الطلبات الأصلية",
            Status = CaseStatus.Closed, Facts = latestFacts,
        };
        db.Add(record);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        _unitOfWorkMock.Setup(u => u.Repository<Case>()).Returns(new GenericRepository<Case>(db));
        _unitOfWorkMock.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken token) => db.SaveChangesAsync(token));

        var unauthorized = await _service.ReplaceFactsAsync(record.Id, new(updatedFacts, latestFacts), Guid.NewGuid(), default);
        unauthorized.Succeeded.Should().BeFalse();
        var conflict = await _service.ReplaceFactsAsync(record.Id, new(reviewedFacts + "\n\nتوضيح من المحامي", reviewedFacts), record.LawyerId, default);
        conflict.StatusCode.Should().Be(System.Net.HttpStatusCode.Conflict);
        (await db.Set<Case>().AsNoTracking().SingleAsync()).Facts.Should().Be(latestFacts);

        var revision = new ReplaceCaseFactsDto(updatedFacts, latestFacts);
        (await _service.ReplaceFactsAsync(record.Id, revision, record.LawyerId, default)).Succeeded.Should().BeTrue();
        db.ChangeTracker.Clear();
        (await _service.ReplaceFactsAsync(record.Id, revision, record.LawyerId, default)).Succeeded.Should().BeTrue();
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);

        var saved = await db.Set<Case>().AsNoTracking().SingleAsync();
        saved.Facts.Should().Be(updatedFacts);
        saved.Title.Should().Be(record.Title);
        saved.Number.Should().Be(record.Number);
        saved.Court.Should().Be(record.Court);
        saved.ClientName.Should().Be(record.ClientName);
        saved.LegalClaims.Should().Be(record.LegalClaims);
        saved.Status.Should().Be(record.Status);
    }

    [Fact]
    public async Task UpdateDetails_preserves_facts_and_links_saved_after_the_form_opened()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new AppDbContext(options);
        var owner = Guid.NewGuid();
        var caseType = new CaseType { Title = "مدني" };
        var record = new Case
        {
            LawyerId = owner, Title = "عنوان القضية", Court = "محكمة القاهرة",
            Facts = "واقعة أضيفت أثناء تحرير بيانات القضية", LegalClaims = "الطلبات الأصلية",
        };
        var regulation = new InternalRegulation { LawyerId = owner, Title = "لائحة أضيفت أثناء التعديل", Content = "النص" };
        db.AddRange(record, regulation, caseType);
        db.Add(new CaseInternalRegulation { CaseId = record.Id, InternalRegulationId = regulation.Id });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        _unitOfWorkMock.Setup(u => u.Repository<Case>()).Returns(new GenericRepository<Case>(db));
        _unitOfWorkMock.Setup(u => u.Repository<CaseType>()).Returns(new GenericRepository<CaseType>(db));
        _unitOfWorkMock.Setup(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()))
            .Returns((CancellationToken token) => db.SaveChangesAsync(token));

        var request = new UpdateCaseDetailsDto("104", new List<int> { caseType.Id },
            "محكمة القاهرة الجديدة", "أحمد حسن", "خالد علي", null);
        (await _service.UpdateDetailsAsync(record.Id, request, Guid.NewGuid(), default)).Succeeded.Should().BeFalse();
        var result = await _service.UpdateDetailsAsync(record.Id, request, owner, default);
        result.Succeeded.Should().BeTrue();
        result.Data!.CaseTypeNames.Should().Equal("مدني");

        var saved = await db.Set<Case>().AsNoTracking().SingleAsync();
        saved.Court.Should().Be("محكمة القاهرة الجديدة");
        saved.Facts.Should().Be(record.Facts);
        saved.Title.Should().Be(record.Title);
        saved.LegalClaims.Should().Be(record.LegalClaims);
        (await db.Set<CaseInternalRegulation>().SingleAsync()).InternalRegulationId.Should().Be(regulation.Id);
    }

    [Fact]
    public async Task CreateCaseAsync_WithValidNewClient_ReturnsSuccess()
    {
        var lawyerId = Guid.NewGuid();
        var caseTypeRepoMock = new Mock<IGenericRepository<Core.Models.CaseType>>();
        var caseRepoMock = new Mock<IGenericRepository<Case>>();
        var clientRepoMock = new Mock<IGenericRepository<Client>>();

        SetupRepository(caseRepoMock);
        SetupRepository(clientRepoMock);
        SetupRepository(caseTypeRepoMock);

        var transactionMock = new Mock<IDbContextTransaction>();
        _unitOfWorkMock.Setup(u => u.BeginTransactionAsync())
            .ReturnsAsync(transactionMock.Object);

        caseTypeRepoMock.Setup(r => r.FirstOrDefaultAsync(
            It.IsAny<System.Linq.Expressions.Expression<Func<Core.Models.CaseType, bool>>>(),
            It.IsAny<CancellationToken>(),
            It.IsAny<System.Linq.Expressions.Expression<Func<Core.Models.CaseType, object>>[]>()))
            .ReturnsAsync((Core.Models.CaseType?)null);

        var dto = new CreateCaseDto
        {
            Title = "Test Case",
            Number = "C-001",
            CaseTypeIds = new List<int> { 1 },
            Court = "Cairo",
            ClientName = "Ahmed",
            Description = "desc",
            Facts = "facts",
            LegalClaims = "claims",
            IsExistedClient = false
        };

        var result = await _service.CreateCaseAsync(dto, lawyerId, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.Title.Should().Be("Test Case");
        caseRepoMock.Verify(r => r.AddAsync(It.IsAny<Case>()), Times.Once);
        clientRepoMock.Verify(r => r.AddAsync(It.IsAny<Client>()), Times.Once);
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task GetByIdAsync_WithOwnershipMismatch_ThrowsForbiddenException()
    {
        var caseId = Guid.NewGuid();
        var ownerLawyerId = Guid.NewGuid();
        var otherLawyerId = Guid.NewGuid();

        var caseEntity = new Case
        {
            Id = caseId,
            LawyerId = ownerLawyerId,
            Title = "Test",
            Number = "C-001",
            CaseTypeId = 1
        };

        var caseRepoMock = new Mock<IGenericRepository<Case>>();
        caseRepoMock.Setup(r => r.FirstOrDefaultAsync(
            It.IsAny<System.Linq.Expressions.Expression<Func<Case, bool>>>(),
            It.IsAny<CancellationToken>(),
            It.IsAny<System.Linq.Expressions.Expression<Func<Case, object>>[]>()))
            .ReturnsAsync(caseEntity);

        SetupRepository(caseRepoMock);

        var act = () => _service.GetByIdAsync(caseId, otherLawyerId, true, CancellationToken.None);

        await act.Should().ThrowAsync<ForbiddenException>();
    }

    [Fact]
    public async Task DeleteCaseAsync_NonExistentCase_ReturnsNotFound()
    {
        var caseRepoMock = new Mock<IGenericRepository<Case>>();
        caseRepoMock.Setup(r => r.FirstOrDefaultAsync(
            It.IsAny<System.Linq.Expressions.Expression<Func<Case, bool>>>(),
            It.IsAny<CancellationToken>(),
            It.IsAny<System.Linq.Expressions.Expression<Func<Case, object>>[]>()))
            .ReturnsAsync((Case?)null);

        SetupRepository(caseRepoMock);

        var result = await _service.DeleteCaseAsync(Guid.NewGuid(), Guid.NewGuid(), true, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task SetArchiveStatusAsync_WithOwnedCase_ArchivesCase()
    {
        var caseId = Guid.NewGuid();
        var lawyerId = Guid.NewGuid();
        var caseEntity = new Case
        {
            Id = caseId,
            LawyerId = lawyerId,
            IsActive = true,
            Title = "Test",
            Number = "C-001",
            CaseTypeId = 1
        };

        var caseRepoMock = new Mock<IGenericRepository<Case>>();
        caseRepoMock.Setup(r => r.FirstOrDefaultAsync(
            It.IsAny<System.Linq.Expressions.Expression<Func<Case, bool>>>(),
            It.IsAny<CancellationToken>(),
            It.IsAny<System.Linq.Expressions.Expression<Func<Case, object>>[]>()))
            .ReturnsAsync(caseEntity);
        caseRepoMock.Setup(r => r.Update(It.IsAny<Case>()))
            .Returns(Task.CompletedTask);

        var caseTypeRepoMock = new Mock<IGenericRepository<Core.Models.CaseType>>();
        caseTypeRepoMock.Setup(r => r.FirstOrDefaultAsync(
            It.IsAny<System.Linq.Expressions.Expression<Func<Core.Models.CaseType, bool>>>(),
            It.IsAny<CancellationToken>(),
            It.IsAny<System.Linq.Expressions.Expression<Func<Core.Models.CaseType, object>>[]>()))
            .ReturnsAsync(new Core.Models.CaseType { Id = 1, Title = "مدني" });

        SetupRepository(caseRepoMock);
        SetupRepository(caseTypeRepoMock);

        var result = await _service.SetArchiveStatusAsync(caseId, true, lawyerId, true, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.IsActive.Should().BeFalse();
        caseRepoMock.Verify(r => r.Update(It.Is<Case>(c => c.Id == caseId && !c.IsActive)), Times.Once);
        _unitOfWorkMock.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task SetArchiveStatusAsync_WithOwnershipMismatch_ThrowsForbiddenException()
    {
        var caseId = Guid.NewGuid();
        var ownerLawyerId = Guid.NewGuid();
        var otherLawyerId = Guid.NewGuid();

        var caseEntity = new Case
        {
            Id = caseId,
            LawyerId = ownerLawyerId,
            Title = "Test",
            Number = "C-001",
            CaseTypeId = 1
        };

        var caseRepoMock = new Mock<IGenericRepository<Case>>();
        caseRepoMock.Setup(r => r.FirstOrDefaultAsync(
            It.IsAny<System.Linq.Expressions.Expression<Func<Case, bool>>>(),
            It.IsAny<CancellationToken>(),
            It.IsAny<System.Linq.Expressions.Expression<Func<Case, object>>[]>()))
            .ReturnsAsync(caseEntity);

        SetupRepository(caseRepoMock);

        var act = () => _service.SetArchiveStatusAsync(caseId, true, otherLawyerId, true, CancellationToken.None);

        await act.Should().ThrowAsync<ForbiddenException>();
    }
}
