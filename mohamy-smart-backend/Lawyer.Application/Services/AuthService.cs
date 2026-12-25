using Lawyer.Application.Common;
using Lawyer.Application.Common.Interface;
using Lawyer.Application.Dto.Auth;
using Lawyer.Application.IServices;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;

namespace Lawyer.Application.Services
{
    public class AuthService : IAuthService
    {
        private readonly UserManager<ApplicationUser> _userManager;
        private readonly ITokenService _tokenService;
        private readonly IUnitOfWork _unitOfWork;
        private readonly ILogger<AuthService> _logger;
        private readonly IAuditService _audit;
        private readonly IDateTimeProvider _dateTimeProvider;
        private readonly IUserContextProvider _userContextProvider;
        private readonly IEmailService _emailService;
        private readonly ISmsSender _smsSender;

        private const string PhoneNotRegisteredMessage = "رقم الهاتف غير مسجّل. يرجى إنشاء حساب أولًا.";


        public AuthService(UserManager<ApplicationUser> userManager, ITokenService tokenService,
            IUnitOfWork unitOfWork, ILogger<AuthService> logger, IAuditService audit, IDateTimeProvider dateTimeProvider, IUserContextProvider userContextProvider, IEmailService emailService, ISmsSender smsSender)
        {
            _userManager = userManager;
            _tokenService = tokenService;
            _unitOfWork = unitOfWork;
            _logger = logger;
            _audit = audit;
            _dateTimeProvider = dateTimeProvider;
            _userContextProvider = userContextProvider;
            _emailService = emailService;
            _smsSender = smsSender;
        }

        private string GetClientIp()
        {
            return _userContextProvider.GetCurrentContext().ClientIp ?? string.Empty;
        }

        private static string MaskPhone(string phoneNumber)
        {
            if (string.IsNullOrWhiteSpace(phoneNumber) || phoneNumber.Length < 4)
                return "****";

            var visible = phoneNumber[^4..];
            return $"***{visible}";
        }

        // Normalize Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits to Latin 0-9,
        // and strip whitespace. Users paste SMS codes or type with a localized keyboard — the hash
        // comparison fails silently without this.
        private static string NormalizeDigits(string? input)
        {
            if (string.IsNullOrEmpty(input)) return string.Empty;
            var sb = new StringBuilder(input.Length);
            foreach (var ch in input)
            {
                if (char.IsWhiteSpace(ch)) continue;
                if (ch >= '\u0660' && ch <= '\u0669') sb.Append((char)('0' + (ch - '\u0660')));
                else if (ch >= '\u06F0' && ch <= '\u06F9') sb.Append((char)('0' + (ch - '\u06F0')));
                else sb.Append(ch);
            }
            return sb.ToString();
        }

        private async Task<Result<string>> EnforceOtpRateLimitAsync(Guid userId, OtpType type, CancellationToken cancellationToken)
        {
            var oneHourAgo = _dateTimeProvider.UtcNow.AddHours(-1);

            var recentOtps = await _unitOfWork.Repository<Otp>()
                .WhereAsync(o => o.UserId == userId && o.Type == type && o.Created > oneHourAgo, cancellationToken);

            if (recentOtps.Count >= 10)
                return ApiExceptionResponse.BadRequest<string>("تم تجاوز الحد الأقصى لطلبات إرسال رمز التحقق. يرجى المحاولة بعد ساعة.");

            var fifteenMinutesAgo = _dateTimeProvider.UtcNow.AddMinutes(-15);
            var failedVerifications = recentOtps.Count(o =>
                o.FailureReason == "AttemptLimitExceeded" && o.Created > fifteenMinutesAgo);

            if (failedVerifications >= 5)
                return ApiExceptionResponse.BadRequest<string>("تم تجاوز الحد الأقصى لمحاولات التحقق الخاطئة. يرجى المحاولة بعد 15 دقيقة.");

            var lastOtp = recentOtps.OrderByDescending(o => o.Created).FirstOrDefault();
            if (lastOtp != null)
            {
                var secondsSinceLast = (int)(_dateTimeProvider.UtcNow - lastOtp.Created).TotalSeconds;
                if (secondsSinceLast < 30)
                    return ApiExceptionResponse.BadRequest<string>($"يرجى الانتظار {30 - secondsSinceLast} ثانية قبل طلب رمز جديد.");
            }

            return ApiExceptionResponse.Success("");
        }

        private async Task<Otp?> GetActiveOtpAsync(Guid userId, OtpType type, CancellationToken cancellationToken)
        {
            return await _unitOfWork.Repository<Otp>()
                .FirstOrDefaultAsync(
                    o => o.UserId == userId &&
                         o.Type == type &&
                         o.ConsumedAtUtc == null &&
                         o.InvalidatedAtUtc == null,
                    cancellationToken);
        }

        private async Task InvalidateActiveOtpsAsync(Guid userId, OtpType type, string reason, CancellationToken cancellationToken)
        {
            var activeOtps = await _unitOfWork.Repository<Otp>()
                .WhereAsync(
                    o => o.UserId == userId &&
                         o.Type == type &&
                         o.ConsumedAtUtc == null &&
                         o.InvalidatedAtUtc == null,
                    cancellationToken);

            foreach (var otp in activeOtps)
            {
                otp.InvalidatedAtUtc = _dateTimeProvider.UtcNow;
                otp.FailureReason = reason;
                await _unitOfWork.Repository<Otp>().Update(otp);
            }
        }

        private async Task<Result<string>> SendRegistrationOtpAsync(ApplicationUser user, CancellationToken cancellationToken)
        {
            var rateLimitResult = await EnforceOtpRateLimitAsync(user.Id, OtpType.register, cancellationToken);
            if (!rateLimitResult.Succeeded)
                return rateLimitResult;

            await InvalidateActiveOtpsAsync(user.Id, OtpType.register, "SupersededByNewOtp", cancellationToken);

            var otpCode = OtpHelper.GenerateOtpCode();
            _logger.LogInformation("OTP generated for {Phone}", MaskPhone(user.PhoneNumber ?? string.Empty));
            var salt = OtpHelper.GenerateSalt();
            var otp = new Otp
            {
                Code = OtpHelper.HashOtpCode(otpCode, salt),
                CodeSalt = salt,
                ExpirationDate = _dateTimeProvider.UtcNow.AddMinutes(5),
                Created = _dateTimeProvider.UtcNow,
                UserId = user.Id,
                Type = OtpType.register,
                DeliveryChannel = "Sms",
                MaskedDestination = MaskPhone(user.PhoneNumber ?? string.Empty),
                AttemptCount = 0,
                MaxAttempts = 5,
                IsVerified = false
            };

            await _unitOfWork.Repository<Otp>().AddAsync(otp);
            await _unitOfWork.SaveChangesAsync(cancellationToken);

            var sent = await _smsSender.SendOtpAsync(
                user.PhoneNumber ?? string.Empty,
                $"رمز تأكيد رقم الهاتف في محامي سمارت هو {otpCode} وصالح لمدة 5 دقائق.",
                $"register:{user.Id}",
                cancellationToken);

            if (!sent)
            {
                otp.FailureReason = "SmsDeliveryFailed";
                await _unitOfWork.Repository<Otp>().Update(otp);
                await _unitOfWork.SaveChangesAsync(cancellationToken);
            }

            var message = sent
                ? $"تم إرسال رمز تأكيد الرقم إلى {otp.MaskedDestination}."
                : "تعذّر إرسال رمز التأكيد حاليًا. يمكنك إعادة المحاولة بعد لحظات.";
            return Result<string>.Success(message, message, new Dictionary<string, object> { ["verificationCodeSent"] = sent });
        }

        public async Task<Result<AuthResponseDto>> Login(LoginDto request, CancellationToken cancellationToken)
			{
            var clientIp = GetClientIp();
            var phone = NormalizeDigits(request.PhoneNumber);

			var existingUser = await _unitOfWork.Repository<ApplicationUser>()
				.AsQueryable()
				.IgnoreQueryFilters()
				.Include(x => x.Lawyer!)
				.FirstOrDefaultAsync(x => x.PhoneNumber == phone, cancellationToken);

            if (existingUser is null || existingUser.UserType != UserType.Lawyer || existingUser.Lawyer is null)
            {
                _logger.LogWarning("Login failed: Lawyer account with phone {Phone} not found. IP: {ClientIp}", phone, clientIp);
                return ApiExceptionResponse.BadRequest<AuthResponseDto>(PhoneNotRegisteredMessage);
            }

            if (!existingUser.PhoneNumberConfirmed)
            {
                _logger.LogWarning("Login failed: User {Phone} has not confirmed phone number. IP: {ClientIp}", phone, clientIp);
                return ApiExceptionResponse.BadRequest<AuthResponseDto>("يجب تأكيد رقم الهاتف أولًا قبل تسجيل الدخول.");
            }

            if (!existingUser.IsActive)
            {
                _logger.LogWarning("Login failed: User {Phone} is inactive. IP: {ClientIp}", phone, clientIp);
                return ApiExceptionResponse.BadRequest<AuthResponseDto>("هذا الحساب موقوف حاليًا. تواصل مع الدعم الفني.");
            }

            if (await _userManager.IsLockedOutAsync(existingUser))
            {
                _logger.LogWarning("Login failed: User {Phone} is locked out. IP: {ClientIp}", phone, clientIp);
                return ApiExceptionResponse.Forbidden<AuthResponseDto>("تم إغلاق الحساب مؤقتًا بسبب محاولات دخول خاطئة. يرجى المحاولة لاحقًا.");
            }

            var passwordValid = await _userManager.CheckPasswordAsync(existingUser, request.Password);
            if (!passwordValid)
            {
                await _userManager.AccessFailedAsync(existingUser);
                _logger.LogWarning("Login failed: Incorrect password for user {Phone}. IP: {ClientIp}", phone, clientIp);
                return ApiExceptionResponse.BadRequest<AuthResponseDto>("رقم الهاتف أو كلمة المرور غير صحيحة.");
            }

            await _userManager.ResetAccessFailedCountAsync(existingUser);

            var roles = await _userManager.GetRolesAsync(existingUser);

            if (!roles.Contains("Lawyer"))
            {
                _logger.LogWarning("Login failed: User {Phone} does not have Lawyer role. IP: {ClientIp}", phone, clientIp);
                return ApiExceptionResponse.BadRequest<AuthResponseDto>("هذا الحساب لا يملك صلاحية الدخول هنا.");
            }

            var refreshToken = await _tokenService.GenerateRefreshToken();
            var session = await UserSessions.StartAsync(_unitOfWork, existingUser.Id, refreshToken, _dateTimeProvider.UtcNow, cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            var token = await _tokenService.CreateToken(existingUser, roles.ToList(), session.Id);

            var dismissedGuidance = await _unitOfWork.Repository<GuidanceDismissal>()
                .WhereAsync(g => g.UserId == existingUser.Id, cancellationToken);

            var response = new AuthResponseDto
            {
                UserId = existingUser.Id.ToString(),
                ProfileId = existingUser.Lawyer?.Id.ToString() ?? string.Empty,
                FullName = existingUser.FullName,
                Phone = existingUser.PhoneNumber ?? string.Empty,
                PhoneNumberConfirmed = existingUser.PhoneNumberConfirmed,
                AccessToken = token,
                RefreshToken = refreshToken,
                Roles = roles.ToList(),
                DismissedGuidanceKeys = dismissedGuidance.Select(g => g.GuidanceKey).ToList()
            };

            _audit.Log("User logged in", new { UserId = existingUser.Id, Phone = existingUser.PhoneNumber });
            _logger.LogInformation("User {Phone} logged in successfully as Lawyer", request.PhoneNumber);
            return Result<AuthResponseDto>.Success(response);
        }

        // One answer for every rejection, so the form does not reveal which admin emails exist.
        private static Result<AuthResponseDto> AdminLoginRejected() =>
            ApiExceptionResponse.BadRequest<AuthResponseDto>("بيانات الدخول غير صحيحة، أو الحساب مغلق مؤقتًا. حاول مرة أخرى لاحقًا.");

        private async Task<bool> VerifyTwoFactorAsync(ApplicationUser admin, string code)
        {
            var normalized = NormalizeDigits(code);
            return await _userManager.VerifyTwoFactorTokenAsync(admin, TokenOptions.DefaultAuthenticatorProvider, normalized)
                || (await _userManager.RedeemTwoFactorRecoveryCodeAsync(admin, normalized)).Succeeded;
        }

        public async Task<Result<TwoFactorSetupDto>> StartAdminTwoFactorAsync(Guid userId)
        {
            var admin = await _userManager.FindByIdAsync(userId.ToString());
            if (admin == null) return ApiExceptionResponse.NotFound<TwoFactorSetupDto>("الحساب غير موجود.");
            if (admin.TwoFactorEnabled) return ApiExceptionResponse.Success(new TwoFactorSetupDto { Enabled = true });

            await _userManager.ResetAuthenticatorKeyAsync(admin);
            var secret = await _userManager.GetAuthenticatorKeyAsync(admin) ?? string.Empty;
            return ApiExceptionResponse.Success(new TwoFactorSetupDto
            {
                Secret = secret,
                SetupUri = $"otpauth://totp/{Uri.EscapeDataString($"Mohamy Smart:{admin.Email}")}?secret={secret}&issuer={Uri.EscapeDataString("Mohamy Smart")}&digits=6"
            });
        }

        public async Task<Result<TwoFactorSetupDto>> SetAdminTwoFactorAsync(Guid userId, bool enable, string code)
        {
            var admin = await _userManager.FindByIdAsync(userId.ToString());
            if (admin == null) return ApiExceptionResponse.NotFound<TwoFactorSetupDto>("الحساب غير موجود.");
            if (admin.TwoFactorEnabled == enable) return ApiExceptionResponse.Success(new TwoFactorSetupDto { Enabled = enable });
            if (await _userManager.IsLockedOutAsync(admin) || !await VerifyTwoFactorAsync(admin, code))
            {
                await _userManager.AccessFailedAsync(admin);
                return ApiExceptionResponse.BadRequest<TwoFactorSetupDto>("رمز التحقق غير صحيح.");
            }

            await _userManager.SetTwoFactorEnabledAsync(admin, enable);
            _audit.Log(enable ? "AdminTwoFactorEnabled" : "AdminTwoFactorDisabled", new { UserId = userId });
            return ApiExceptionResponse.Success(new TwoFactorSetupDto
            {
                Enabled = enable,
                RecoveryCodes = enable ? (await _userManager.GenerateNewTwoFactorRecoveryCodesAsync(admin, 8))?.ToList() ?? [] : []
            });
        }

        public async Task<Result<TwoFactorSetupDto>> GetAdminTwoFactorAsync(Guid userId)
        {
            var admin = await _userManager.FindByIdAsync(userId.ToString());
            return admin == null
                ? ApiExceptionResponse.NotFound<TwoFactorSetupDto>("الحساب غير موجود.")
                : ApiExceptionResponse.Success(new TwoFactorSetupDto { Enabled = admin.TwoFactorEnabled });
        }

        public async Task<Result<AuthResponseDto>> AdminLogin(AdminLoginDto request, CancellationToken cancellationToken)
        {
            var clientIp = GetClientIp();

            var existingUser = await _userManager.Users.IgnoreQueryFilters().FirstOrDefaultAsync(x=>x.Email==request.Email);
			if (existingUser is null)
            {
                _logger.LogWarning("Admin login failed: User with email {Email} not found. IP: {ClientIp}", request.Email, clientIp);
                return AdminLoginRejected();
            }

            if (await _userManager.IsLockedOutAsync(existingUser))
            {
                _logger.LogWarning("Admin login failed: User {Email} is locked out. IP: {ClientIp}", request.Email, clientIp);
                return AdminLoginRejected();
            }

            var passwordValid = await _userManager.CheckPasswordAsync(existingUser, request.Password);
            if (!passwordValid)
            {
                await _userManager.AccessFailedAsync(existingUser);
                _logger.LogWarning("Admin login failed: Incorrect password for user {Email}. IP: {ClientIp}", request.Email, clientIp);
                return AdminLoginRejected();
            }

            var roles = await _userManager.GetRolesAsync(existingUser);
            if (!existingUser.IsActive || !roles.Contains("Admin"))
            {
                _logger.LogWarning("Admin login failed: User {Email} is inactive or not an admin. IP: {ClientIp}", request.Email, clientIp);
                return AdminLoginRejected();
            }

            if (existingUser.TwoFactorEnabled)
            {
                if (string.IsNullOrWhiteSpace(request.TwoFactorCode))
                    return Result<AuthResponseDto>.Error(HttpStatusCode.Forbidden, "أدخل رمز التحقق من تطبيق المصادقة.", [AdminLoginDto.TwoFactorRequired]);

                if (!await VerifyTwoFactorAsync(existingUser, request.TwoFactorCode))
                {
                    await _userManager.AccessFailedAsync(existingUser);
                    _logger.LogWarning("Admin login failed: Incorrect second factor for user {Email}. IP: {ClientIp}", request.Email, clientIp);
                    return Result<AuthResponseDto>.Error(HttpStatusCode.Forbidden, "رمز التحقق غير صحيح.", [AdminLoginDto.TwoFactorRequired]);
                }
            }

            await _userManager.ResetAccessFailedCountAsync(existingUser);

            var refreshToken = await _tokenService.GenerateRefreshToken();
            var session = await UserSessions.StartAsync(_unitOfWork, existingUser.Id, refreshToken, _dateTimeProvider.UtcNow, cancellationToken);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            var token = await _tokenService.CreateToken(existingUser, roles.ToList(), session.Id);

            var dismissedGuidance = await _unitOfWork.Repository<GuidanceDismissal>()
                .WhereAsync(g => g.UserId == existingUser.Id, cancellationToken);

            var response = new AuthResponseDto
            {
                UserId = existingUser.Id.ToString(),
                FullName = existingUser.FullName,
                Phone = existingUser.PhoneNumber ?? string.Empty,
                PhoneNumberConfirmed = existingUser.PhoneNumberConfirmed,
                AccessToken = token,
                RefreshToken = refreshToken,
                Roles = roles.ToList(),
                DismissedGuidanceKeys = dismissedGuidance.Select(g => g.GuidanceKey).ToList()
            };

            _audit.Log("Admin logged in", new { UserId = existingUser.Id, Email = existingUser.Email });
            _logger.LogInformation("Admin {Email} logged in successfully", request.Email);
            return Result<AuthResponseDto>.Success(response);
        }


		public async Task<Result<AuthResponseDto>> Register(RegisterDto request, CancellationToken cancellationToken)
		{
			var phone = NormalizeDigits(request.PhoneNumber);
			var email = (request.Email ?? string.Empty).Trim();
			var fullName = PlainTextInputGuard.NormalizePlainText(request.FullName);
			var governorate = PlainTextInputGuard.NormalizePlainText(request.Governorate);
			_logger.LogInformation("Starting registration for {Phone}", phone);

			var existingByPhone = await _unitOfWork.Repository<ApplicationUser>()
				.AsQueryable()
				.IgnoreQueryFilters()
				.FirstOrDefaultAsync(x => x.PhoneNumber == phone, cancellationToken);

			if (existingByPhone != null)
			{
				if (existingByPhone.PhoneNumberConfirmed)
				{
					_logger.LogWarning("Registration blocked: phone {Phone} already has a confirmed account.", phone);
					return Result<AuthResponseDto>.Error(System.Net.HttpStatusCode.Conflict, "رقم الهاتف مسجّل بالفعل. يمكنك تسجيل الدخول أو استعادة كلمة المرور.");
				}

				existingByPhone.FullName = fullName;
				existingByPhone.Governorate = governorate;
				existingByPhone.AgreedToTerms = request.AgreeToTerms;
				existingByPhone.Email = email;
				existingByPhone.UserName = phone;
				existingByPhone.NormalizedUserName = phone.ToUpperInvariant();
				existingByPhone.NormalizedEmail = email.ToUpperInvariant();

				var resetToken = await _userManager.GeneratePasswordResetTokenAsync(existingByPhone);
				var resetResult = await _userManager.ResetPasswordAsync(existingByPhone, resetToken, request.Password);
				if (!resetResult.Succeeded)
					return ApiExceptionResponse.BadRequest<AuthResponseDto>(resetResult.Errors.First().Description);

				await _unitOfWork.SaveChangesAsync(cancellationToken);

				return await CompleteRegistrationAsync(existingByPhone, "تم تحديث بياناتك وإعادة إرسال رمز تأكيد الرقم.", cancellationToken);
			}

			var existingByEmail = await _unitOfWork.Repository<ApplicationUser>()
				.AsQueryable()
				.IgnoreQueryFilters()
				.FirstOrDefaultAsync(x => x.Email == email, cancellationToken);

			if (existingByEmail != null)
			{
				if (existingByEmail.PhoneNumberConfirmed)
				{
					_logger.LogWarning("Registration blocked: email {Email} already used by confirmed account.", email);
					return Result<AuthResponseDto>.Error(System.Net.HttpStatusCode.Conflict, "البريد الإلكتروني مستخدم بالفعل. جرّب بريدًا آخر أو قم بتسجيل الدخول.");
				}

				using (var transaction = await _unitOfWork.BeginTransactionAsync())
				{
					existingByEmail.FullName = fullName;
					existingByEmail.Governorate = governorate;
					existingByEmail.AgreedToTerms = request.AgreeToTerms;
					existingByEmail.UserName = phone;
					existingByEmail.PhoneNumber = phone;
					existingByEmail.NormalizedUserName = phone.ToUpperInvariant();

					var resetToken = await _userManager.GeneratePasswordResetTokenAsync(existingByEmail);
					var resetResult = await _userManager.ResetPasswordAsync(existingByEmail, resetToken, request.Password);
					if (!resetResult.Succeeded)
						return ApiExceptionResponse.BadRequest<AuthResponseDto>(resetResult.Errors.First().Description);

					// The old number's code must expire even if resend is still throttled.
					await InvalidateActiveOtpsAsync(existingByEmail.Id, OtpType.register, "PhoneNumberChanged", cancellationToken);
					await _unitOfWork.SaveChangesAsync(cancellationToken);
					await transaction.CommitAsync(cancellationToken);
				}

				return await CompleteRegistrationAsync(existingByEmail, "تم تحديث رقم الهاتف وإرسال رمز تأكيد جديد.", cancellationToken);
			}

			var user = new ApplicationUser
			{
				UserName = phone,
				PhoneNumber = phone,
				PhoneNumberConfirmed = false,
				Email = email,
				FullName = fullName,
				Governorate = governorate,
				AgreedToTerms = request.AgreeToTerms,
				IsActive = false,
				UserType = UserType.Lawyer
			};

			var createResult = await _userManager.CreateAsync(user, request.Password);
			if (!createResult.Succeeded)
			{
				var identityErrors = string.Join("; ", createResult.Errors.Select(e => $"{e.Code}: {e.Description}"));
				_logger.LogError("User creation failed for {Phone}. Errors: {Errors}", phone, identityErrors);
				return ApiExceptionResponse.BadRequest<AuthResponseDto>(createResult.Errors.First().Description);
			}

			await _userManager.AddToRoleAsync(user, "Lawyer");

			var regResult = await CompleteRegistrationAsync(user, "تم إنشاء الحساب وإرسال رمز تأكيد الرقم.", cancellationToken);

			if (regResult.Succeeded && regResult.Data != null)
			{
				_logger.LogInformation("Pending registration for {Phone}, Lawyer {LawyerId}. Awaiting phone verification.", phone, regResult.Data.ProfileId);
				_audit.Log("UserRegistered_Pending", new
				{
					user.Id,
					user.PhoneNumber,
					LawyerProfileId = Guid.Parse(regResult.Data.ProfileId),
				});
			}

			return regResult;
		}

		private async Task<Result<AuthResponseDto>> CompleteRegistrationAsync(ApplicationUser user, string successMessage, CancellationToken cancellationToken)
		{
			var lawyer = await _unitOfWork.Repository<Core.Models.Lawyer>()
				.AsQueryable()
				.IgnoreQueryFilters()
				.FirstOrDefaultAsync(l => l.ApplicationUserId == user.Id, cancellationToken);

			if (lawyer == null)
			{
				lawyer = new Core.Models.Lawyer { ApplicationUserId = user.Id, IsActive = false };
				await _unitOfWork.Repository<Core.Models.Lawyer>().AddAsync(lawyer);
				await _unitOfWork.SaveChangesAsync(cancellationToken);
			}

			var otpResult = await SendRegistrationOtpAsync(user, cancellationToken);

			var roles = await _userManager.GetRolesAsync(user);

			return ApiExceptionResponse.Success(new AuthResponseDto
			{
				UserId = user.Id.ToString(),
				FullName = user.FullName,
				Phone = user.PhoneNumber ?? string.Empty,
				PhoneNumberConfirmed = false,
				RequiresPhoneVerification = true,
				Roles = roles.ToList(),
				ProfileId = lawyer.Id.ToString(),
			}, otpResult.Message ?? successMessage, otpResult.Meta ?? new Dictionary<string, object> { ["verificationCodeSent"] = false });
		}

        public async Task<Result<string>> RequestPhoneVerificationAsync(RequestPhoneVerificationDto request, CancellationToken cancellationToken)
        {
            var phone = NormalizeDigits(request.PhoneNumber);
            // Pre-verification users have IsActive=false — bypass the global filter.
            var user = await _unitOfWork.Repository<ApplicationUser>()
                .AsQueryable()
                .IgnoreQueryFilters()
                .Include(x => x.Lawyer!)
                .FirstOrDefaultAsync(x => x.PhoneNumber == phone, cancellationToken);

            if (user == null || user.UserType != UserType.Lawyer || user.Lawyer is null)
                return ApiExceptionResponse.BadRequest<string>(PhoneNotRegisteredMessage);

            if (user.PhoneNumberConfirmed)
            {
                const string message = "رقم الهاتف مؤكد بالفعل. يمكنك تسجيل الدخول.";
                return Result<string>.Success(message, message, new Dictionary<string, object> { ["verificationCodeSent"] = false });
            }

            return await SendRegistrationOtpAsync(user, cancellationToken);
        }

        public async Task<Result<bool>> VerifyPhoneNumberAsync(VerifyPhoneNumberDto request, CancellationToken cancellationToken)
        {
            var phone = NormalizeDigits(request.PhoneNumber);
            var user = await _unitOfWork.Repository<ApplicationUser>()
                .AsQueryable()
                .IgnoreQueryFilters()
                .FirstOrDefaultAsync(x => x.PhoneNumber == phone, cancellationToken);

            if (user == null)
                return ApiExceptionResponse.BadRequest<bool>("رمز التحقق غير صحيح أو منتهي الصلاحية.");

            var otpEntity = await GetActiveOtpAsync(user.Id, OtpType.register, cancellationToken);
            if (otpEntity == null)
                return ApiExceptionResponse.BadRequest<bool>("رمز التحقق غير صحيح أو منتهي الصلاحية.");

            if (otpEntity.ExpirationDate < _dateTimeProvider.UtcNow)
            {
                otpEntity.InvalidatedAtUtc = _dateTimeProvider.UtcNow;
                otpEntity.FailureReason = "Expired";
                await _unitOfWork.Repository<Otp>().Update(otpEntity);
                await _unitOfWork.SaveChangesAsync(cancellationToken);
                return ApiExceptionResponse.BadRequest<bool>("رمز التحقق غير صحيح أو منتهي الصلاحية.");
            }

            var trimmedCode = NormalizeDigits(request.Code);
            bool isValid = OtpHelper.MatchesOtp(trimmedCode, otpEntity.Code, otpEntity.CodeSalt);
            _logger.LogInformation("OTP verification attempted for {Phone}, IsValid: {IsValid}", MaskPhone(phone), isValid);

            if (!isValid)
            {
                otpEntity.AttemptCount++;
                if (otpEntity.AttemptCount >= otpEntity.MaxAttempts)
                {
                    otpEntity.InvalidatedAtUtc = _dateTimeProvider.UtcNow;
                    otpEntity.FailureReason = "AttemptLimitExceeded";
                }

                await _unitOfWork.Repository<Otp>().Update(otpEntity);
                await _unitOfWork.SaveChangesAsync(cancellationToken);
                return ApiExceptionResponse.BadRequest<bool>("رمز التحقق غير صحيح أو منتهي الصلاحية.");
            }

            using var transaction = await _unitOfWork.BeginTransactionAsync();
            try
            {
                otpEntity.IsVerified = true;
                otpEntity.ConsumedAtUtc = _dateTimeProvider.UtcNow;
                user.PhoneNumberConfirmed = true;
                user.IsActive = true;

                await _unitOfWork.Repository<Otp>().Update(otpEntity);
                await _userManager.UpdateAsync(user);

                var lawyer = await _unitOfWork.Repository<Core.Models.Lawyer>()
                    .FirstOrDefaultAsync(l => l.ApplicationUserId == user.Id, cancellationToken);
                if (lawyer != null && !lawyer.IsActive)
                {
                    lawyer.IsActive = true;
                    await _unitOfWork.Repository<Core.Models.Lawyer>().Update(lawyer);

                    const string trialPlanName = "الباقة التجريبية";
                    const string legacyTrialPlanName = "Free Trial";

                    var freeTrialPlan = await _unitOfWork.Repository<Subscription>()
                        .FirstOrDefaultTrackedAsync(x => x.Name == trialPlanName || x.Name == legacyTrialPlanName, cancellationToken);

                    if (freeTrialPlan == null)
                    {
                        freeTrialPlan = new Subscription
                        {
                            Name = trialPlanName,
                            Price = 0,
                            Features = "Basic Features",
                            AiRequestsLimit = 10,
                            DurationDays = 7,
                            IsActive = true
                        };
                        await _unitOfWork.Repository<Subscription>().AddAsync(freeTrialPlan);
                        _logger.LogInformation("Trial plan created automatically (first-time setup) with 10 AI requests limit.");
                    }
                    else
                    {
                        bool updated = false;
                        if (freeTrialPlan.Name == legacyTrialPlanName)
                        {
                            freeTrialPlan.Name = trialPlanName;
                            updated = true;
                        }
                        if (freeTrialPlan.AiRequestsLimit == 1)
                        {
                            freeTrialPlan.AiRequestsLimit = 10;
                            updated = true;
                        }
                        if (updated)
                        {
                            await _unitOfWork.Repository<Subscription>().Update(freeTrialPlan);
                            _logger.LogInformation("Trial plan properties updated: name normalized or limit set to 10.");
                        }
                    }

					var existingTrialSub = await _unitOfWork.Repository<LawyerSubscription>()
						.AsQueryable()
						.IgnoreQueryFilters()
						.Include(ls => ls.Subscription)
						.FirstOrDefaultAsync(ls => ls.LawyerId == lawyer.Id && (ls.Subscription.Name == trialPlanName || ls.Subscription.Name == legacyTrialPlanName), cancellationToken);

					if (existingTrialSub != null)
					{
						_logger.LogInformation("Lawyer {LawyerId} already has an existing trial subscription record. Not subscribing again.", lawyer.Id);
					}
					else
					{
						var freeTrialSub = new LawyerSubscription
						{
							Lawyer = lawyer,
							LawyerId = lawyer.Id,
							Subscription = freeTrialPlan,
							SubscriptionId = freeTrialPlan.Id,
							UsedAiRequests = 0,
							StartDate = DateTime.UtcNow,
							EndDate = DateTime.UtcNow.AddDays(freeTrialPlan.DurationDays),
							IsActive = true
						};

						await _unitOfWork.Repository<LawyerSubscription>().AddAsync(freeTrialSub);
						_logger.LogInformation("Lawyer {LawyerId} activated and subscribed to trial plan after phone verification.", lawyer.Id);
					}
				}

                await _unitOfWork.SaveChangesAsync(cancellationToken);
                await transaction.CommitAsync(cancellationToken);
            }
            catch
            {
                await transaction.RollbackAsync(cancellationToken);
                throw;
            }

            if (!string.IsNullOrWhiteSpace(user.Email))
            {
                var encodedFullName = WebUtility.HtmlEncode(user.FullName ?? string.Empty);
                var emailContent = $@"
                    <h2>مرحباً {encodedFullName}،</h2>
                    <p>يسعدنا انضمامك إلى منصة <strong>محامي سمارت</strong>.</p>
                    <p>تم <span style=""color: #34BF49; font-weight: bold;"">تأكيد رقم هاتفك وتفعيل حسابك بنجاح</span>.</p>
                    <p>يمكنك الآن تسجيل الدخول إلى المنصة والبدء في إدارة أعمالك القانونية بكل احترافية وسهولة.</p>";

                await _emailService.SendEmailAsync(
                    user.Email,
                    "مرحباً بك في محامي سمارت",
                    EmailTemplateBuilder.BuildEmailTemplate("مرحباً بك في محامي سمارت", emailContent),
                    "WelcomeEmail",
                    $"register:{user.Id}",
                    user.Id,
                    "welcome-email",
                    "phone-verification",
                    cancellationToken);
            }

            return ApiExceptionResponse.Success(true, "تم تأكيد رقم الهاتف بنجاح. يمكنك الآن تسجيل الدخول.");
        }


		public async Task<Result<string>> ForgetPasswordAsync(ForgetPasswordDto request, CancellationToken cancellationToken)
		{
            var phone = NormalizeDigits(request.PhoneNumber);
            if (string.IsNullOrWhiteSpace(phone))
                return ApiExceptionResponse.Success("إذا كان الحساب موجودًا، فسيتم إرسال رمز الاستعادة إلى وسيلة التواصل المسجلة.");

			var user = await _unitOfWork.Repository<ApplicationUser>()
				.FirstOrDefaultAsync(u =>
					u.PhoneNumber == phone,
					cancellationToken);

			if (user is null)
				return ApiExceptionResponse.Success("إذا كان الحساب موجودًا، فسيتم إرسال رمز الاستعادة إلى وسيلة التواصل المسجلة.");

            var rateLimitResult = await EnforceOtpRateLimitAsync(user.Id, OtpType.forgetPassword, cancellationToken);
            if (!rateLimitResult.Succeeded)
            {
                _logger.LogWarning("OTP rate limit exceeded for user {UserId} on forget-password", user.Id);
                return ApiExceptionResponse.Success("إذا كان الحساب موجودًا، فسيتم إرسال رمز الاستعادة إلى وسيلة التواصل المسجلة.");
            }

			var otpCode = OtpHelper.GenerateOtpCode();
			var expiry = _dateTimeProvider.UtcNow.AddMinutes(5);
            var existingOtps = await _unitOfWork.Repository<Otp>()
                .WhereAsync(o => o.UserId == user.Id && o.Type == OtpType.forgetPassword && o.ConsumedAtUtc == null && o.InvalidatedAtUtc == null, cancellationToken);
            foreach (var existing in existingOtps)
            {
                existing.InvalidatedAtUtc = _dateTimeProvider.UtcNow;
                existing.FailureReason = "SupersededByNewOtp";
                await _unitOfWork.Repository<Otp>().Update(existing);
            }

            var forgetSalt = OtpHelper.GenerateSalt();
			var otp = new Otp
			{
					Code = OtpHelper.HashOtpCode(otpCode, forgetSalt),
					CodeSalt = forgetSalt,
					ExpirationDate = expiry,
                    Created = _dateTimeProvider.UtcNow,
					UserId = user.Id,
                Type = OtpType.forgetPassword,
                DeliveryChannel = "Sms",
                MaskedDestination = MaskPhone(user.PhoneNumber ?? string.Empty),
                AttemptCount = 0,
                MaxAttempts = 5,
                FailureReason = null,
                IsVerified = false,
			};
			await _unitOfWork.Repository<Otp>().AddAsync(otp);
			await _unitOfWork.SaveChangesAsync(cancellationToken);

            var smsMessage = $"رمز استعادة كلمة المرور في محامي سمارت هو {otpCode} وصالح لمدة 5 دقائق.";
            var smsSent = await _smsSender.SendOtpAsync(user.PhoneNumber ?? string.Empty, smsMessage, $"forgot-password:{user.Id}", cancellationToken);

            if (!smsSent)
            {
                otp.FailureReason = "SmsDeliveryFailed";
            }

            await _unitOfWork.Repository<Otp>().Update(otp);
            await _unitOfWork.SaveChangesAsync(cancellationToken);

            _logger.LogInformation("Password reset OTP generated for user {UserId}", user.Id);
			return ApiExceptionResponse.Success("إذا كان الحساب موجودًا، فسيتم إرسال رمز الاستعادة إلى وسيلة التواصل المسجلة.");
		}

		// ---------------------
		// Verify OTP
		// ---------------------
		public async Task<Result<bool>> VerifyOtpAsync(VerifyOtpDto request, CancellationToken cancellationToken)
		{
            var phone = NormalizeDigits(request.PhoneNumber);
            var code = NormalizeDigits(request.Code);
            var user = await _unitOfWork.Repository<ApplicationUser>()
                .FirstOrDefaultAsync(u => u.PhoneNumber == phone, cancellationToken);

            if (user == null)
                return ApiExceptionResponse.BadRequest<bool>("رمز التحقق غير صحيح أو منتهي الصلاحية.");

			var otpEntity = await _unitOfWork.Repository<Otp>()
				.FirstOrDefaultAsync(o =>
					o.UserId == user.Id &&
                    o.Type == OtpType.forgetPassword &&
                    o.ConsumedAtUtc == null &&
                    o.InvalidatedAtUtc == null,
                    cancellationToken);

			if (otpEntity == null)
				return ApiExceptionResponse.BadRequest<bool>("رمز التحقق غير صحيح أو منتهي الصلاحية.");

            if (otpEntity.ExpirationDate < _dateTimeProvider.UtcNow)
            {
                otpEntity.InvalidatedAtUtc = _dateTimeProvider.UtcNow;
                otpEntity.FailureReason = "Expired";
                await _unitOfWork.Repository<Otp>().Update(otpEntity);
                await _unitOfWork.SaveChangesAsync(cancellationToken);
				return ApiExceptionResponse.BadRequest<bool>("رمز التحقق غير صحيح أو منتهي الصلاحية.");
            }

            if (!OtpHelper.MatchesOtp(code, otpEntity.Code, otpEntity.CodeSalt))
            {
                otpEntity.AttemptCount++;
                if (otpEntity.AttemptCount >= otpEntity.MaxAttempts)
                {
                    otpEntity.InvalidatedAtUtc = _dateTimeProvider.UtcNow;
                    otpEntity.FailureReason = "AttemptLimitExceeded";
                }
                await _unitOfWork.Repository<Otp>().Update(otpEntity);
                await _unitOfWork.SaveChangesAsync(cancellationToken);
				return ApiExceptionResponse.BadRequest<bool>("رمز التحقق غير صحيح أو منتهي الصلاحية.");
            }

            otpEntity.IsVerified = true;
            await _unitOfWork.Repository<Otp>().Update(otpEntity);
            await _unitOfWork.SaveChangesAsync(cancellationToken);
			return ApiExceptionResponse.Success(true, "تم التحقق من الرمز بنجاح.");
		}

		// ---------------------
		// Reset Password
		// ---------------------
		public async Task<Result<string>> ResetPasswordAsync(ResetPasswordDto request, CancellationToken cancellationToken)
		{
            var phone = NormalizeDigits(request.PhoneNumber);
            var otpCode = NormalizeDigits(request.OtpCode);
            var user = await _unitOfWork.Repository<ApplicationUser>()
                .FirstOrDefaultAsync(u => u.PhoneNumber == phone, cancellationToken);

            if (user is null)
                return ApiExceptionResponse.BadRequest<string>("رمز التحقق غير صحيح أو منتهي الصلاحية.");

			var otpEntity = await _unitOfWork.Repository<Otp>()
				.FirstOrDefaultAsync(o =>
					o.UserId == user.Id &&
                    o.Type == OtpType.forgetPassword &&
                    o.ConsumedAtUtc == null &&
                    o.InvalidatedAtUtc == null,
					cancellationToken);

			if (otpEntity == null ||
                otpEntity.ExpirationDate < _dateTimeProvider.UtcNow ||
                !OtpHelper.MatchesOtp(otpCode, otpEntity.Code, otpEntity.CodeSalt) ||
                !otpEntity.IsVerified)
				return ApiExceptionResponse.BadRequest<string>("رمز التحقق غير صحيح أو منتهي الصلاحية.");

			var resetToken = await _userManager.GeneratePasswordResetTokenAsync(user);
			var resetResult = await _userManager.ResetPasswordAsync(user, resetToken, request.NewPassword);

			if (!resetResult.Succeeded)
				return ApiExceptionResponse.BadRequest<string>("تعذر إعادة تعيين كلمة المرور.");

			user.RefreshToken = null;
			user.RefreshTokenExpiresAt = null;
			await UserSessions.RevokeAllAsync(_unitOfWork, user.Id, _dateTimeProvider.UtcNow, cancellationToken);
			await _unitOfWork.Repository<ApplicationUser>().Update(user);

            otpEntity.ConsumedAtUtc = _dateTimeProvider.UtcNow;
            otpEntity.IsVerified = false;
			await _unitOfWork.SaveChangesAsync(cancellationToken);

            if (!string.IsNullOrWhiteSpace(user.Email))
            {
                var emailContent = $@"
                    <h2>مرحباً،</h2>
                    <p>نعلمك بأنه قد <span style=""color: #34BF49; font-weight: bold;"">تم تغيير كلمة المرور</span> الخاصة بحسابك بنجاح.</p>
                    <p style=""background-color: #FBFAE8; padding: 16px; border-radius: 8px; border-right: 4px solid #EF950A; margin-top: 24px;"">
                        <strong>ملاحظة أمنية:</strong> إذا لم تقم بهذا الإجراء، يرجى التواصل مع فريق الدعم الفني فوراً لحماية حسابك.
                    </p>";

                await _emailService.SendEmailAsync(
                    user.Email,
                    "تم تغيير كلمة المرور - محامي سمارت",
                    EmailTemplateBuilder.BuildEmailTemplate("تم تغيير كلمة المرور", emailContent),
                    "PasswordResetCompleted",
                    $"password-reset:{user.Id}:{otpEntity.Id}",
                    user.Id,
                    "password-reset-completed",
                    "reset-password",
                    cancellationToken);
            }

			_logger.LogInformation("Password reset successfully for user {UserId}", user.Id);
			return ApiExceptionResponse.Success("تمت إعادة تعيين كلمة المرور بنجاح.");
		}


		public async Task<Result<AuthResponseDto>> RefreshTokenAsync(RefreshTokenRequest request, CancellationToken cancellationToken)
		{
			var now = _dateTimeProvider.UtcNow;
			var hashedToken = UserSessions.Hash(request.RefreshToken);
			var graceStart = now - UserSessions.RotationGrace;

			Task<UserSession?> FindSessionAsync() => _unitOfWork.Repository<UserSession>()
				.FirstOrDefaultTrackedAsync(s => s.RevokedAt == null && s.ExpiresAt > now &&
					(s.RefreshTokenHash == hashedToken || (s.PreviousTokenHash == hashedToken && s.RotatedAt > graceStart)), cancellationToken);
			Task<ApplicationUser?> FindUserAsync(Guid? id) => _unitOfWork.Repository<ApplicationUser>()
				.AsQueryable()
				.Include(x => x.Lawyer!)
				.FirstOrDefaultAsync(u => id != null
					? u.Id == id
					: u.RefreshToken == hashedToken && u.RefreshTokenExpiresAt > now, cancellationToken);

			var session = await FindSessionAsync();
			var user = await FindUserAsync(session?.UserId);
			// A parallel tab may have moved this pre-upgrade login to a session between the two reads.
			if (user == null && session == null && (session = await FindSessionAsync()) != null)
				user = await FindUserAsync(session.UserId);

			if (user == null || !user.IsActive)
				return ApiExceptionResponse.BadRequest<AuthResponseDto>("انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى.");

			// Empty means "keep the refresh cookie you already have": a parallel tab has just rotated it.
			var newRefreshToken = string.Empty;
			if (session == null)
			{
				// Sessions opened before the UserSessions table existed are moved over once.
				newRefreshToken = await _tokenService.GenerateRefreshToken();
				session = await UserSessions.StartAsync(_unitOfWork, user.Id, newRefreshToken, now, cancellationToken);
				// Other tabs still hold the old token for a moment.
				session.PreviousTokenHash = hashedToken;
				await _unitOfWork.Repository<ApplicationUser>().Update(user);
				user.RefreshToken = null;
				user.RefreshTokenExpiresAt = null;
				// Identity's concurrency token: only one tab can move the login.
				user.ConcurrencyStamp = Guid.NewGuid().ToString();
				try
				{
					await _unitOfWork.SaveChangesAsync(cancellationToken);
				}
				catch (DbUpdateConcurrencyException)
				{
					newRefreshToken = string.Empty;
					_unitOfWork.Repository<UserSession>().Delete(session);
					session = await FindSessionAsync();
					if (session == null)
						return ApiExceptionResponse.BadRequest<AuthResponseDto>("انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى.");
				}
			}
			else if (session.RefreshTokenHash == hashedToken)
			{
				newRefreshToken = await _tokenService.GenerateRefreshToken();
				UserSessions.Rotate(session, newRefreshToken, now);
				try
				{
					await _unitOfWork.SaveChangesAsync(cancellationToken);
				}
				catch (DbUpdateConcurrencyException)
				{
					newRefreshToken = string.Empty;
				}
			}

			var roles = await _userManager.GetRolesAsync(user);
			var newJwt = await _tokenService.CreateToken(user, roles, session.Id);

			var dismissedGuidance = await _unitOfWork.Repository<GuidanceDismissal>()
				.WhereAsync(g => g.UserId == user.Id, cancellationToken);

			var response = new AuthResponseDto
			{
				UserId = user.Id.ToString(),
				ProfileId = user.Lawyer?.Id.ToString() ?? string.Empty,
				FullName = user.FullName,
				Phone = user.PhoneNumber ?? string.Empty,
				AccessToken = newJwt,
				RefreshToken = newRefreshToken,
				Roles = roles.ToList(),
				DismissedGuidanceKeys = dismissedGuidance.Select(g => g.GuidanceKey).ToList()
			};

			_logger.LogInformation("Refresh token renewed for user {UserId}", user.Id);
			return ApiExceptionResponse.Success(response, "تم تجديد الجلسة بنجاح.");
		}

		public async Task<Result<bool>> RevokeRefreshTokenAsync(RevokeRefreshTokenRequest request, CancellationToken cancellationToken)
		{
			var hashedToken = UserSessions.Hash(request.RefreshToken);
			var session = await _unitOfWork.Repository<UserSession>()
				.FirstOrDefaultTrackedAsync(s => s.RevokedAt == null &&
					(s.RefreshTokenHash == hashedToken || s.PreviousTokenHash == hashedToken), cancellationToken);

			if (session == null)
				return ApiExceptionResponse.BadRequest<bool>("جلسة غير صالحة.");

			session.RevokedAt = _dateTimeProvider.UtcNow;
			await _unitOfWork.SaveChangesAsync(cancellationToken);

			_logger.LogInformation("Session revoked for user {UserId}", session.UserId);
			return ApiExceptionResponse.Success(true, "تم إنهاء الجلسة بنجاح.");
		}



	}
}
