using Lawyer.Application.Common.Interface;
using Lawyer.Application.Dtos.Client;
using Lawyer.Application.Services;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Infrastructure.Persistence.Repositories;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Lawyer.Tests.Services;

public class ClientServiceTests : IDisposable
{
    private readonly AppDbContext _dbContext;
    private readonly Mock<ILogger<ClientService>> _loggerMock;
    private readonly Mock<IFileUploadService> _fileUploadServiceMock;

    public ClientServiceTests()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"ClientServiceTests-{Guid.NewGuid()}")
            .Options;

        _dbContext = new AppDbContext(options);
        _loggerMock = new Mock<ILogger<ClientService>>();
        _fileUploadServiceMock = new Mock<IFileUploadService>();
    }

    private ClientService CreateSut()
    {
        var userManager = CreateUserManager();
        var unitOfWork = new UnitOfWork(_dbContext, userManager);
        return new ClientService(unitOfWork, _loggerMock.Object, _fileUploadServiceMock.Object);
    }

    private static UserManager<ApplicationUser> CreateUserManager()
    {
        var store = new Mock<IUserStore<ApplicationUser>>();
        return new Mock<UserManager<ApplicationUser>>(
            store.Object, null!, null!, null!, null!, null!, null!, null!, null!).Object;
    }

    [Fact]
    public async Task GetByIdAsync_ClientWithLinkedCase_ReturnsItsCaseType()
    {
        var clientId = Guid.NewGuid();
        var lawyerId = Guid.NewGuid();

        _dbContext.Clients.Add(new Client
        {
            Id = clientId,
            ClientName = "Ali",
            LawyerId = lawyerId,
            IsActive = true
        });
        _dbContext.Cases.Add(new Case
        {
            ClientId = clientId,
            LawyerId = lawyerId,
            Title = "قضية مرتبطة",
            CaseType = new CaseType { Title = "مدني" }
        });
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();

        var sut = CreateSut();
        var result = await sut.GetByIdAsync(clientId, true, lawyerId, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data.Should().NotBeNull();
        result.Data!.ClientName.Should().Be("Ali");
        result.Data.Id.Should().Be(clientId);
        result.Data.Cases.Should().ContainSingle().Which.CaseTypeName.Should().Be("مدني");
    }

    [Fact]
    public async Task Client_directory_chooses_recent_active_case_from_the_same_office()
    {
        var owner = Guid.NewGuid();
        var client = new Client { LawyerId = owner, ClientName = "موكل", IsActive = true };
        var withoutCase = new Client { LawyerId = owner, ClientName = "موكل آخر", IsActive = true };
        var active = new Case { Client = client, LawyerId = owner, Number = "١٠٤", Title = "قضية نشطة", IsActive = true,
            Created = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc) };
        var older = new Case { Client = client, LawyerId = owner, Number = "١٠٥", IsActive = true, Created = active.Created.AddDays(-1) };
        var archived = new Case { Client = client, LawyerId = owner, Number = "١٠٦", IsActive = false, Created = active.Created.AddDays(1) };
        var foreign = new Case { Client = client, LawyerId = Guid.NewGuid(), Number = "١٠٧", IsActive = true, Created = active.Created.AddDays(1) };
        _dbContext.AddRange(client, withoutCase, active, older, archived, foreign);
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();

        var result = await CreateSut().GetAllAsync(1, 10, owner, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        var clients = result.Data!.Items;
        clients.Should().HaveCount(2);
        clients.Single(item => item.Id == client.Id).LinkedCase.Should()
            .Be(new ClientCaseLinkDto(active.Id, active.Number, active.Title));
        clients.Single(item => item.Id == withoutCase.Id).LinkedCase.Should().BeNull();
    }

    [Theory]
    [InlineData("01000000104")]
    [InlineData("٠١٠ (٠٠٠٠) ٠١٠٤")]
    [InlineData("۰۱۰-۰۰۰۰.۰۱۰۴")]
    public async Task Client_directory_matches_formatted_phone_numbers_within_the_owning_office(string search)
    {
        var owner = Guid.NewGuid();
        const string savedPhone = "٠١۰-0000\u00a00۱٠٤";
        var match = new Client { LawyerId = owner, ClientName = "أحمد حسن", PhoneNumber = savedPhone, IsActive = true };
        _dbContext.Clients.AddRange(match,
            new Client { LawyerId = owner, ClientName = "أحمد حسن", PhoneNumber = "01000000105", IsActive = true },
            new Client { LawyerId = owner, ClientName = "موكل مؤرشف", PhoneNumber = savedPhone, IsActive = false },
            new Client { LawyerId = Guid.NewGuid(), ClientName = "موكل مكتب آخر", PhoneNumber = savedPhone, IsActive = true });
        await _dbContext.SaveChangesAsync();

        var result = await CreateSut().GetAllAsync(1, 1, owner, CancellationToken.None, search);

        result.Succeeded.Should().BeTrue();
        result.Data!.TotalCount.Should().Be(1);
        result.Data.Items.Should().ContainSingle().Which.Id.Should().Be(match.Id);
    }

    [Fact]
    public async Task GetByIdAsync_ClientNotFound_ReturnsNotFound()
    {
        var sut = CreateSut();
        var result = await sut.GetByIdAsync(Guid.NewGuid(), true, Guid.NewGuid(), CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task GetByIdAsync_OwnershipMismatch_ThrowsForbiddenException()
    {
        var clientId = Guid.NewGuid();
        var ownerLawyerId = Guid.NewGuid();
        var otherLawyerId = Guid.NewGuid();

        _dbContext.Clients.Add(new Client
        {
            Id = clientId,
            ClientName = "Ali",
            LawyerId = ownerLawyerId,
            IsActive = true
        });
        await _dbContext.SaveChangesAsync();

        var sut = CreateSut();
        var act = () => sut.GetByIdAsync(clientId, true, otherLawyerId, CancellationToken.None);

        await act.Should().ThrowAsync<ForbiddenException>();
    }

    public void Dispose()
    {
        _dbContext.Database.EnsureDeleted();
        _dbContext.Dispose();
    }
}
