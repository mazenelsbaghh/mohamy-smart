using Lawyer.Application.Common;
using Lawyer.Application.Common.Interface;
using Lawyer.Application.Dto.Auth;
using Lawyer.Application.IServices;
using Lawyer.Application.Services;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Infrastructure.Persistence.Repositories;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging;

namespace Lawyer.Tests.Services;

public class AuthServiceTests : IDisposable
{
    private readonly AppDbContext _dbContext;
    private readonly Mock<UserManager<ApplicationUser>> _userManagerMock;
    private readonly Mock<ITokenService> _tokenServiceMock;
    private readonly Mock<ILogger<AuthService>> _loggerMock;
    private readonly Mock<IAuditService> _auditMock;
    private readonly Mock<IDateTimeProvider> _dateTimeProviderMock;
    private readonly Mock<IUserContextProvider> _userContextProviderMock;
    private readonly Mock<IEmailService> _emailServiceMock;
    private readonly Mock<ISmsSender> _smsSenderMock;

    public AuthServiceTests()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"AuthServiceTests-{Guid.NewGuid()}")
            .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning))
            .Options;

        _dbContext = new AppDbContext(options);

        var store = new Mock<IUserStore<ApplicationUser>>();
        _userManagerMock = new Mock<UserManager<ApplicationUser>>(
            store.Object, null!, null!, null!, null!, null!, null!, null!, null!);

        _tokenServiceMock = new Mock<ITokenService>();
        _loggerMock = new Mock<ILogger<AuthService>>();
        _auditMock = new Mock<IAuditService>();
        _dateTimeProviderMock = new Mock<IDateTimeProvider>();
        _userContextProviderMock = new Mock<IUserContextProvider>();
        _emailServiceMock = new Mock<IEmailService>();
        _smsSenderMock = new Mock<ISmsSender>();

        _userContextProviderMock.Setup(x => x.GetCurrentContext()).Returns(new UserContext
        {
            ClientIp = "127.0.0.1"
        });

        _dateTimeProviderMock.Setup(x => x.UtcNow).Returns(DateTime.UtcNow);
    }

    private AuthService CreateSut()
    {
        var userManager = CreateUserManager();
        var unitOfWork = new UnitOfWork(_dbContext, userManager);
        return new AuthService(
            _userManagerMock.Object,
            _tokenServiceMock.Object,
            unitOfWork,
            _loggerMock.Object,
            _auditMock.Object,
            _dateTimeProviderMock.Object,
            _userContextProviderMock.Object,
            _emailServiceMock.Object,
            _smsSenderMock.Object);
    }

    private static UserManager<ApplicationUser> CreateUserManager()
    {
        var store = new Mock<IUserStore<ApplicationUser>>();
        return new Mock<UserManager<ApplicationUser>>(
            store.Object, null!, null!, null!, null!, null!, null!, null!, null!).Object;
    }

    [Fact]
    public async Task Login_WithNonExistentPhone_ReturnsBadRequest()
    {
        var sut = CreateSut();
        var loginDto = new LoginDto { PhoneNumber = "01000000000", Password = "Password123!" };

        var result = await sut.Login(loginDto, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.BadRequest);
        result.Message.Should().Be("رقم الهاتف غير مسجّل. يرجى إنشاء حساب أولًا.");
    }

    [Fact]
    public async Task Login_WithInactiveUser_ReturnsBadRequest()
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            PhoneNumber = "01000000000",
            UserName = "01000000000",
            PhoneNumberConfirmed = true,
            IsActive = false,
            UserType = UserType.Lawyer
        };

        _dbContext.Users.Add(user);

        var lawyer = new Core.Models.Lawyer
        {
            ApplicationUserId = user.Id,
            IsActive = false
        };
        _dbContext.Set<Core.Models.Lawyer>().Add(lawyer);
        await _dbContext.SaveChangesAsync();

        var sut = CreateSut();
        var loginDto = new LoginDto { PhoneNumber = "01000000000", Password = "Password123!" };

        var result = await sut.Login(loginDto, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.BadRequest);
        result.Message.Should().Be("هذا الحساب موقوف حاليًا. تواصل مع الدعم الفني.");
    }

    [Fact]
    public async Task Login_WithUnconfirmedLawyerAccount_ReturnsPhoneConfirmationError()
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            PhoneNumber = "01000000001",
            UserName = "01000000001",
            PhoneNumberConfirmed = false,
            IsActive = false,
            UserType = UserType.Lawyer
        };

        _dbContext.Users.Add(user);
        _dbContext.Set<Core.Models.Lawyer>().Add(new Core.Models.Lawyer
        {
            ApplicationUserId = user.Id,
            IsActive = false
        });
        await _dbContext.SaveChangesAsync();

        var sut = CreateSut();
        var loginDto = new LoginDto { PhoneNumber = "01000000001", Password = "Password123!" };

        var result = await sut.Login(loginDto, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.BadRequest);
        result.Message.Should().Be("يجب تأكيد رقم الهاتف أولًا قبل تسجيل الدخول.");
    }

    [Fact]
    public async Task Login_WithUserWithoutLawyerProfile_ReturnsPhoneNotRegistered()
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            PhoneNumber = "01000000002",
            UserName = "01000000002",
            PhoneNumberConfirmed = false,
            IsActive = false,
            UserType = UserType.Lawyer
        };

        _dbContext.Users.Add(user);
        await _dbContext.SaveChangesAsync();

        var sut = CreateSut();
        var loginDto = new LoginDto { PhoneNumber = "01000000002", Password = "Password123!" };

        var result = await sut.Login(loginDto, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.BadRequest);
        result.Message.Should().Be("رقم الهاتف غير مسجّل. يرجى إنشاء حساب أولًا.");
    }

    [Fact]
    public async Task RequestPhoneVerification_WithUserWithoutLawyerProfile_ReturnsPhoneNotRegistered()
    {
        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            PhoneNumber = "01000000003",
            UserName = "01000000003",
            PhoneNumberConfirmed = false,
            IsActive = false,
            UserType = UserType.Lawyer
        };

        _dbContext.Users.Add(user);
        await _dbContext.SaveChangesAsync();

        var sut = CreateSut();
        var request = new RequestPhoneVerificationDto { PhoneNumber = "01000000003" };

        var result = await sut.RequestPhoneVerificationAsync(request, CancellationToken.None);

        result.Succeeded.Should().BeFalse();
        result.StatusCode.Should().Be(System.Net.HttpStatusCode.BadRequest);
        result.Message.Should().Be("رقم الهاتف غير مسجّل. يرجى إنشاء حساب أولًا.");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task RequestPhoneVerification_AfterCooldown_ReportsDeliveryAndInvalidatesOldOtp(bool sent)
    {
        var now = new DateTime(2026, 5, 8, 10, 0, 0, DateTimeKind.Utc);
        _dateTimeProviderMock.Setup(x => x.UtcNow).Returns(now);
        _smsSenderMock
            .Setup(x => x.SendOtpAsync("01158040808", It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(sent);

        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            PhoneNumber = "01158040808",
            UserName = "01158040808",
            PhoneNumberConfirmed = false,
            IsActive = false,
            UserType = UserType.Lawyer
        };

        _dbContext.Users.Add(user);
        _dbContext.Set<Core.Models.Lawyer>().Add(new Core.Models.Lawyer
        {
            ApplicationUserId = user.Id,
            IsActive = false
        });
        _dbContext.Set<Otp>().Add(new Otp
        {
            UserId = user.Id,
            Type = OtpType.register,
            Code = OtpHelper.HashOtpCode("111111", "old-salt"),
            CodeSalt = "old-salt",
            ExpirationDate = now.AddMinutes(4),
            Created = now.AddSeconds(-31),
            DeliveryChannel = "Sms",
            MaskedDestination = "***0808",
            MaxAttempts = 5
        });
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();

        var sut = CreateSut();
        var result = await sut.RequestPhoneVerificationAsync(
            new RequestPhoneVerificationDto { PhoneNumber = "01158040808" },
            CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Meta.Should().ContainKey("verificationCodeSent").WhoseValue.Should().Be(sent);
        result.Message.Should().Be(sent
            ? "تم إرسال رمز تأكيد الرقم إلى ***0808."
            : "تعذّر إرسال رمز التأكيد حاليًا. يمكنك إعادة المحاولة بعد لحظات.");
        _smsSenderMock.Verify(
            x => x.SendOtpAsync("01158040808", It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()),
            Times.Once);

        var otps = await _dbContext.Set<Otp>()
            .Where(x => x.UserId == user.Id && x.Type == OtpType.register)
            .OrderBy(x => x.Created)
            .ToListAsync();
        otps.Should().HaveCount(2);
        otps[0].InvalidatedAtUtc.Should().Be(now);
        otps[0].FailureReason.Should().Be("SupersededByNewOtp");
        otps[1].InvalidatedAtUtc.Should().BeNull();
        otps[1].FailureReason.Should().Be(sent ? null : "SmsDeliveryFailed");
    }

    [Fact]
    public async Task Register_WithCorrectedPhoneDuringCooldown_InvalidatesTheOldCodeWithoutSendingAgain()
    {
        var now = new DateTime(2026, 5, 8, 10, 0, 0, DateTimeKind.Utc);
        _dateTimeProviderMock.Setup(x => x.UtcNow).Returns(now);
        _userManagerMock.Setup(x => x.GeneratePasswordResetTokenAsync(It.IsAny<ApplicationUser>())).ReturnsAsync("reset-token");
        _userManagerMock.Setup(x => x.ResetPasswordAsync(It.IsAny<ApplicationUser>(), "reset-token", It.IsAny<string>()))
            .ReturnsAsync(IdentityResult.Success);
        _userManagerMock.Setup(x => x.GetRolesAsync(It.IsAny<ApplicationUser>())).ReturnsAsync(new List<string> { "Lawyer" });

        var account = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            PhoneNumber = "01000000104",
            UserName = "01000000104",
            Email = "example@example.invalid",
            PhoneNumberConfirmed = false,
            IsActive = false,
            UserType = UserType.Lawyer
        };
        _dbContext.Users.Add(account);
        _dbContext.Set<Core.Models.Lawyer>().Add(new Core.Models.Lawyer { ApplicationUserId = account.Id, IsActive = false });
        _dbContext.Set<Otp>().Add(new Otp
        {
            UserId = account.Id,
            Type = OtpType.register,
            Code = OtpHelper.HashOtpCode("111111", "old-salt"),
            CodeSalt = "old-salt",
            Created = now.AddSeconds(-10),
            ExpirationDate = now.AddMinutes(4),
            DeliveryChannel = "Sms",
            MaskedDestination = "***0104",
            MaxAttempts = 5
        });
        await _dbContext.SaveChangesAsync();
        _dbContext.ChangeTracker.Clear();

        var result = await CreateSut().Register(new RegisterDto
        {
            PhoneNumber = "01100000105",
            Email = account.Email,
            Password = "OnlyExample5@",
            FullName = "محامٍ تجريبي",
            Governorate = "القاهرة",
            AgreeToTerms = true
        }, CancellationToken.None);

        result.Succeeded.Should().BeTrue();
        result.Data!.Phone.Should().Be("01100000105");
        result.Message.Should().Contain("20 ثانية");
        result.Meta.Should().ContainKey("verificationCodeSent").WhoseValue.Should().Be(false);
        var oldCode = await _dbContext.Set<Otp>().SingleAsync(x => x.UserId == account.Id);
        oldCode.InvalidatedAtUtc.Should().Be(now);
        oldCode.FailureReason.Should().Be("PhoneNumberChanged");
        _smsSenderMock.Verify(x => x.SendOtpAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    public void Dispose()
    {
        _dbContext.Database.EnsureDeleted();
        _dbContext.Dispose();
    }
}
