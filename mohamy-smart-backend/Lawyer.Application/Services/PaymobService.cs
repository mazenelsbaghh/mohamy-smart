using Hangfire;
using Lawyer.Application.Dtos;
using Lawyer.Application.IServices;
using Lawyer.Core.Common;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Lawyer.Core.Setting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Lawyer.Application.Services
{
	public class PaymobService : IPaymobService
	{
		private const int CheckoutSeconds = 3600;
		private readonly IUnitOfWork _unitOfWork;
		private readonly ISubscriptionService _subscriptionService;
		private readonly IHttpClientFactory _httpClientFactory;
		private readonly PaymobSettings _settings;
		private readonly ILogger<PaymobService> _logger;
		private readonly IBackgroundJobClient? _backgroundJobs;

		public PaymobService(
			IUnitOfWork unitOfWork,
			ISubscriptionService subscriptionService,
			IHttpClientFactory httpClientFactory,
			IOptions<PaymobSettings> settings,
			ILogger<PaymobService> logger,
			IBackgroundJobClient? backgroundJobs = null)
		{
			_unitOfWork = unitOfWork;
			_subscriptionService = subscriptionService;
			_httpClientFactory = httpClientFactory;
			_settings = settings.Value;
			_logger = logger;
			_backgroundJobs = backgroundJobs;
		}

		public async Task<Result<InitiatePaymentResponseDto>> InitiatePaymentAsync(
			Guid lawyerId, int subscriptionId, string paymentMethod, string billingCycle, CancellationToken ct, decimal? expectedPrice = null, int? expectedDays = null)
		{
			if (paymentMethod?.ToLower() is not ("card" or "wallet"))
				return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>("طريقة الدفع غير صالحة. يجب أن تكون 'card' أو 'wallet'");

			var lawyer = await _unitOfWork.Repository<Core.Models.Lawyer>()
				.FirstOrDefaultAsync(x => x.Id == lawyerId, ct, x => x.ApplicationUser);

			if (lawyer == null)
				return ApiExceptionResponse.NotFound<InitiatePaymentResponseDto>("حساب المحامي غير موجود.");

			var plan = await _unitOfWork.Repository<Subscription>().GetByIdAsync(subscriptionId);
			if (plan == null)
				return ApiExceptionResponse.NotFound<InitiatePaymentResponseDto>("باقة الاشتراك غير موجودة.");

			var isYearly = billingCycle?.ToLower() == "yearly";

			if (!plan.IsActive || plan.DurationDays <= 0 || plan.Price < 0 || (isYearly && plan.YearlyDurationDays is <= 0))
				return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>("الباقة غير متاحة أو مدتها غير صالحة.");

			if (isYearly && plan.YearlyPrice is null or <= 0)
				return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>("Yearly billing is not available for this plan");

			var quotedAt = DateTime.UtcNow;
            var price = plan.PriceAt(isYearly, Subscription.BillingDay(quotedAt))!.Value;
            var days = isYearly ? plan.YearlyDurationDays ?? 365 : plan.DurationDays;
            if ((expectedPrice.HasValue && expectedPrice != price) || (expectedDays.HasValue && expectedDays != days))
                return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>("تغيّر السعر أو المدة. راجع الباقة مجددًا قبل الدفع.");
			if (plan.Product == "Office" && !await _unitOfWork.Repository<OfficePolicy>()
                .AnyAsync(p => p.Id == 1 && p.RequireSubscription, ct))
                return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>("إدارة المكتب متاحة للجميع حاليًا.");
            if (price > 21474836 || Math.Round(price, 2) != price || (plan.Product != "AI" && price <= 0) ||
                (plan.Product == "Office" && await _unitOfWork.Repository<LawyerSubscription>().AnyAsync(
                    s => s.LawyerId == lawyerId && s.IsActive && s.EndDate > DateTime.UtcNow && s.Subscription.Product != "Office", ct)))
                return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>("إدارة المكتب مشمولة في اشتراك الذكاء الاصطناعي الساري. راجع الباقة والسعر.");
            var amountCents = (int)(price * 100);

			// Bypass Paymob for Free/Zero-Price Plans
			if (amountCents == 0)
			{
				var subResult = await _subscriptionService.SubscribeAsync(lawyerId, subscriptionId, isYearly ? "yearly" : "monthly", ct);
				if (!subResult.Succeeded)
					return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>(subResult.Message);
				
				return ApiExceptionResponse.Success(new InitiatePaymentResponseDto
				{
					PaymentId = Guid.Empty,
					PaymentUrl = string.Empty,
					Status = PaymentStatus.Success.ToString()
				}, "تم تفعيل الباقة بنجاح.");
			}

			// The retry cooldown is shorter than the gateway checkout lifetime.
			var cutoff = DateTime.UtcNow.AddMinutes(-5);
			var recentAttempt = await _unitOfWork.Repository<Payment>().AnyAsync(
				x => x.LawyerId == lawyerId && x.SubscriptionId == subscriptionId
					&& x.Status == PaymentStatus.Pending && x.Created > cutoff, ct);
			if (recentAttempt)
				return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>(
					"لديك عملية دفع قيد الانتظار لهذه الباقة. يرجى إتمامها أو المحاولة مرة أخرى بعد 5 دقائق.");

			var integrationId = paymentMethod.ToLower() switch
			{
				"card" => _settings.CardIntegrationId,
				"wallet" => _settings.MobileIntegrationId,
				_ => null
			};

			if (integrationId == null)
				return ApiExceptionResponse.BadRequest<InitiatePaymentResponseDto>("طريقة الدفع غير صالحة. يرجى استخدام البطاقة البنكية أو المحفظة الإلكترونية.");

			var specialReference = Guid.NewGuid().ToString("N")[..12];

			var intentionPayload = new
			{
				amount = amountCents,
				currency = "EGP",
				payment_methods = new[] { int.TryParse(integrationId, out var integrationIdInt) ? integrationIdInt : 0 },
				billing_data = new
				{
					apartment = "N/A",
					first_name = lawyer.ApplicationUser.FullName?.Split(' ').FirstOrDefault() ?? "N/A",
					last_name = lawyer.ApplicationUser.FullName?.Split(' ').LastOrDefault() ?? "N/A",
					street = "N/A",
					building = "N/A",
					phone_number = lawyer.ApplicationUser.PhoneNumber ?? "N/A",
					country = "EG",
					email = lawyer.ApplicationUser.Email ?? "N/A",
					floor = "N/A",
					state = "N/A",
					city = "N/A"
				},
				items = new[]
				{
					new
					{
						name = $"Subscription Plan - {plan.Name} ({(isYearly ? "Yearly" : "Monthly")})",
						amount = amountCents,
						description = $"Lawyer Subscription Payment for {plan.Name} plan ({(isYearly ? "Yearly" : "Monthly")})",
						quantity = 1
					}
				},
				extras = new Dictionary<string, string>
				{
					{ "lawyerId", lawyerId.ToString() },
					{ "subscriptionId", subscriptionId.ToString() },
					{ "billingCycle", isYearly ? "yearly" : "monthly" }
				},
				special_reference = specialReference,
				merchant_order_id = specialReference,
				expiration = CheckoutSeconds,
				redirection_url = $"{_settings.CallbackBaseUrl}/api/v1/payment/callback",
				notification_url = $"{_settings.CallbackBaseUrl}/api/v1/payment/server-callback"
			};

			try
			{
				var client = _httpClientFactory.CreateClient("Paymob");
				var request = new HttpRequestMessage(HttpMethod.Post, "v1/intention/");
				request.Headers.Authorization = new AuthenticationHeaderValue("Token", _settings.SecretKey);
				request.Content = new StringContent(
					JsonSerializer.Serialize(intentionPayload),
					Encoding.UTF8,
					"application/json");

				var response = await client.SendAsync(request, ct);
				var responseContent = await response.Content.ReadAsStringAsync(ct);

				if (!response.IsSuccessStatusCode)
				{
					_logger.LogError("Paymob API error: {StatusCode} - {Error}", response.StatusCode, responseContent);
					return ApiExceptionResponse.ServerError<InitiatePaymentResponseDto>("تعذر إنشاء طلب الدفع. يرجى المحاولة لاحقاً.");
				}

				using var doc = JsonDocument.Parse(responseContent);
				var clientSecret = doc.RootElement.GetProperty("client_secret").GetString();

				// Save payment record
				var payment = new Payment
				{
					Created = quotedAt,
					LawyerId = lawyerId,
					SubscriptionId = subscriptionId,
					Amount = price,
					Currency = "EGP",
					PaymentMethod = paymentMethod,
					TransactionId = specialReference,
					Status = PaymentStatus.Pending,
					BillingCycle = isYearly ? "yearly" : "monthly"
				};

				await _unitOfWork.Repository<Payment>().AddAsync(payment);
				await _unitOfWork.SaveChangesAsync(ct);

				var paymentUrl = $"https://accept.paymob.com/unifiedcheckout/?publicKey={_settings.PublicKey}&clientSecret={clientSecret}";

				_logger.LogInformation("Payment initiated for Lawyer {LawyerId}, Plan {PlanName}, TransactionId {TransactionId}",
					lawyerId, plan.Name, specialReference);

				return ApiExceptionResponse.Success(new InitiatePaymentResponseDto
				{
					PaymentId = payment.Id,
					PaymentUrl = paymentUrl,
					Status = payment.Status.ToString()
				}, "Payment initiated successfully");
			}
			catch (Exception ex)
			{
				_logger.LogError(ex, "Error creating Paymob payment intention");
				return ApiExceptionResponse.ServerError<InitiatePaymentResponseDto>("حدث خطأ غير متوقع أثناء معالجة الدفع. يرجى المحاولة لاحقاً.");
			}
		}

		public async Task<Result<string>> HandleServerCallbackAsync(string hmac, JsonElement payload, CancellationToken ct)
		{
			try
			{
				var obj = payload.GetProperty("obj");

				var data = string.Concat(
					GetField(obj, "amount_cents"),
					GetField(obj, "created_at"),
					GetField(obj, "currency"),
					GetField(obj, "error_occured"),
					GetField(obj, "has_parent_transaction"),
					GetField(obj, "id"),
					GetField(obj, "integration_id"),
					GetField(obj, "is_3d_secure"),
					GetField(obj, "is_auth"),
					GetField(obj, "is_capture"),
					GetField(obj, "is_refunded"),
					GetField(obj, "is_standalone_payment"),
					GetField(obj, "is_voided"),
					GetNestedField(obj, "order.id"),
					GetField(obj, "owner"),
					GetField(obj, "pending"),
					GetNestedField(obj, "source_data.pan"),
					GetNestedField(obj, "source_data.sub_type"),
					GetNestedField(obj, "source_data.type"),
					GetField(obj, "success")
				);

				var calculatedHmac = ComputeHmacSHA512(data, _settings.HMAC);
				if (!hmac.Equals(calculatedHmac, StringComparison.OrdinalIgnoreCase))
				{
					_logger.LogWarning("Invalid HMAC in server callback");
					return ApiExceptionResponse.Unauthorized<string>("Invalid HMAC signature");
				}

				var merchantOrderId = GetNestedField(obj, "order.merchant_order_id");
				var success = GetField(obj, "success").Equals("true", StringComparison.OrdinalIgnoreCase);
				if (GetField(obj, "pending").Equals("true", StringComparison.OrdinalIgnoreCase))
					return ApiExceptionResponse.Success("Payment pending");

				var receipt = new GatewayReceipt(GetField(obj, "id"), GetField(obj, "amount_cents"), GetField(obj, "currency"));

				if (new[] { "is_refund", "is_void", "is_refunded", "is_voided" }.Any(field => IsTrue(obj, field)))
					return success
						? await ReversePaymentAsync(obj, merchantOrderId, receipt, payload.ToString())
						: ApiExceptionResponse.Success("Refund was not completed");

				return await ProcessVerifiedCallbackAsync(new VerifiedCallback(
					merchantOrderId, success, receipt, payload.ToString()));
			}
			catch (Exception ex)
			{
				_logger.LogError(ex, "Error processing server callback");
				return ApiExceptionResponse.ServerError<string>("Error processing payment callback");
			}
		}

		private bool IsTrue(JsonElement obj, string field) =>
			GetField(obj, field).Equals("true", StringComparison.OrdinalIgnoreCase);

		/// <summary>
		/// Records a refund or void made at the gateway. A full reversal ends the subscription it paid for;
		/// a partial one keeps access and is left for an admin to review.
		/// </summary>
		private async Task<Result<string>> ReversePaymentAsync(JsonElement obj, string merchantOrderId, GatewayReceipt receipt, string payload)
		{
			using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
			var ct = timeout.Token;
			await using var transaction = await _unitOfWork.BeginSerializableTransactionAsync(ct);
			var payment = await _unitOfWork.Repository<Payment>()
				.FirstOrDefaultTrackedAsync(x => x.TransactionId == merchantOrderId, ct);
			if (payment == null)
				return ApiExceptionResponse.NotFound<string>("Payment not found");
			if (payment.Status == PaymentStatus.Refunded)
				return ApiExceptionResponse.Success("Payment already processed");

			// The refund is its own transaction and points at the original; an updated original points at itself.
			var original = GetField(obj, "parent_transaction");
			if (!long.TryParse(original, out _)) original = receipt.TransactionId;
			if (!string.IsNullOrEmpty(payment.PaymobTransactionId) && payment.PaymobTransactionId != original)
			{
				_logger.LogError("Reversal {TransactionId} does not match payment {PaymentId}", receipt.TransactionId, payment.Id);
				return ApiExceptionResponse.BadRequest<string>("Reversal does not match the payment");
			}

			var voided = IsTrue(obj, "is_void") || IsTrue(obj, "is_voided");
			var isRefundTransaction = IsTrue(obj, "is_refund");
			var refundedCents = new[] { GetField(obj, "refunded_amount_cents"), isRefundTransaction ? receipt.AmountCents : string.Empty }
				.Select(value => decimal.TryParse(value, System.Globalization.CultureInfo.InvariantCulture, out var cents) ? cents : 0).Max();
			var full = voided || refundedCents >= payment.Amount * 100;

			var wasActive = payment.Status == PaymentStatus.Success;
			payment.Status = full ? PaymentStatus.Refunded : PaymentStatus.NeedsReview;
			payment.PaymobTransactionId ??= original;
			payment.CallbackPayload = payload;

			if (full && wasActive) await EndPaidSubscriptionAsync(payment, ct);
			await _unitOfWork.SaveChangesAsync(ct);
			if (transaction != null) await transaction.CommitAsync(ct);

			_logger.LogWarning("Payment {PaymentId} was reversed at the gateway. Full: {Full}", payment.Id, full);
			return ApiExceptionResponse.Success("Payment reversal recorded");
		}

		private async Task EndPaidSubscriptionAsync(Payment payment, CancellationToken ct)
		{
			// A later purchase of the same plan pays for the current term, so refunding an older one must not end it.
			var paidAgain = await _unitOfWork.Repository<Payment>().AnyAsync(p => p.Id != payment.Id && p.LawyerId == payment.LawyerId
				&& p.SubscriptionId == payment.SubscriptionId && p.Status == PaymentStatus.Success && p.Created > payment.Created, ct);
			if (paidAgain) return;

			var term = await _unitOfWork.Repository<LawyerSubscription>().FirstOrDefaultTrackedAsync(
				s => s.LawyerId == payment.LawyerId && s.SubscriptionId == payment.SubscriptionId && s.IsActive
					&& s.StartDate >= payment.Created, ct, s => s.Subscription);
			if (term == null) return;

			// Office renewals carry over unused days, so take back only the days this payment bought.
			var days = payment.BillingCycle == "yearly" ? term.Subscription.YearlyDurationDays ?? 365 : term.Subscription.DurationDays;
			var now = DateTime.UtcNow;
			term.EndDate = term.EndDate.AddDays(-days);
			if (term.EndDate > now) return;
			term.EndDate = now;
			term.IsActive = false;
		}

		public async Task<Result<string>> HandleLocalGetCallbackAsync(string merchantOrderId, bool success, string hmacData, string receivedHmac, GatewayReceipt receipt, CancellationToken ct)
		{
			if (!VerifyCallbackHmac(hmacData, receivedHmac))
				return ApiExceptionResponse.Unauthorized<string>("Invalid HMAC signature");

			try
			{
				return await ProcessVerifiedCallbackAsync(new VerifiedCallback(merchantOrderId, success, receipt, null));
			}
			catch (Exception ex)
			{
				_logger.LogError(ex, "Error processing local GET callback");
				return ApiExceptionResponse.ServerError<string>("Error processing payment callback");
			}
		}

		private async Task<Result<string>> ProcessVerifiedCallbackAsync(VerifiedCallback callback)
		{
			// A disconnected caller cannot undo a verified payment.
			using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
			var payment = await _unitOfWork.Repository<Payment>()
				.FirstOrDefaultAsync(x => x.TransactionId == callback.MerchantOrderId, timeout.Token);

			if (payment == null)
			{
				_logger.LogWarning("Payment not found for merchant_order_id: {OrderId}", callback.MerchantOrderId);
				return ApiExceptionResponse.NotFound<string>("Payment not found");
			}

			if (payment.Status != PaymentStatus.Pending &&
				!(callback.Success && payment.Status is PaymentStatus.Expired or PaymentStatus.Failed))
				return ApiExceptionResponse.Success("Payment already processed");

			try
			{
				return await CompletePaymentAsync(payment, callback, timeout.Token);
			}
			catch (DbUpdateConcurrencyException ex) when (ex.Entries.Any(entry => entry.Entity is Payment))
			{
				var finalized = await _unitOfWork.Repository<Payment>().AnyAsync(
					x => x.Id == payment.Id && (x.Status == PaymentStatus.Success || x.Status == PaymentStatus.NeedsReview || (!callback.Success && x.Status == PaymentStatus.Failed)),
					timeout.Token);
				if (!finalized)
					throw;

				return ApiExceptionResponse.Success("Payment already processed");
			}
		}

		private async Task<PaymentStatus> ResolvePaymentStatusAsync(Payment payment, VerifiedCallback callback, CancellationToken ct)
		{
			if (!callback.Success) return PaymentStatus.Failed;
			var receipt = callback.Receipt;
			if (!int.TryParse(receipt.AmountCents, out var cents) || cents != payment.Amount * 100
				|| !string.Equals(receipt.Currency, payment.Currency, StringComparison.OrdinalIgnoreCase)
				|| string.IsNullOrWhiteSpace(receipt.TransactionId))
				return PaymentStatus.NeedsReview;

			var duplicate = await _unitOfWork.Repository<Payment>().AnyAsync(
				p => p.Id != payment.Id && p.PaymobTransactionId == receipt.TransactionId, ct);
			if (duplicate) return PaymentStatus.NeedsReview;

			// A newer activation must never be replaced by an overlapping checkout.
			var plan = await _unitOfWork.Repository<Subscription>().GetByIdAsync(payment.SubscriptionId);
            if (plan == null || !plan.IsActive || plan.PriceAt(payment.BillingCycle == "yearly", Subscription.BillingDay(payment.Created)) != payment.Amount)
                return PaymentStatus.NeedsReview;
            var office = plan.Product == "Office";
            var superseded = await _unitOfWork.Repository<LawyerSubscription>().AnyAsync(
				s => s.LawyerId == payment.LawyerId && s.IsActive && (s.Subscription.Product == "Office") == office && s.StartDate >= payment.Created, ct);
			return superseded ? PaymentStatus.NeedsReview : PaymentStatus.Success;
		}

		private async Task<Result<string>> CompletePaymentAsync(Payment payment, VerifiedCallback callback, CancellationToken ct)
		{
			Guid? activatedSubscriptionId = null;
			await using (var transaction = await _unitOfWork.BeginSerializableTransactionAsync(ct))
			{
				payment.Status = await ResolvePaymentStatusAsync(payment, callback, ct);
				payment.PaymobTransactionId = callback.Receipt.TransactionId;
				payment.CallbackPayload = callback.Payload;

				await _unitOfWork.Repository<Payment>().Update(payment);
				await _unitOfWork.SaveChangesAsync(ct);

				if (payment.Status == PaymentStatus.Success)
				{
					var activation = await _subscriptionService.ActivateSubscriptionAsync(
						payment.LawyerId, payment.SubscriptionId, payment.BillingCycle, ct);
					if (!activation.Succeeded || activation.Data is not { } subscription)
					{
						_logger.LogError("Unable to activate subscription for payment {PaymentId}: {Reason}", payment.Id, activation.Message);
						return ApiExceptionResponse.ServerError<string>("Unable to activate paid subscription");
					}

					activatedSubscriptionId = subscription.Id;
				}

				if (transaction != null) await transaction.CommitAsync(ct);
			}

			if (payment.Status == PaymentStatus.NeedsReview)
			{
				_logger.LogError("Payment {PaymentId} needs reconciliation with gateway transaction {TransactionId}",
					payment.Id, payment.PaymobTransactionId);
				return ApiExceptionResponse.Success("Payment requires reconciliation");
			}

			if (activatedSubscriptionId is not { } subscriptionId)
			{
				_logger.LogWarning("Payment failed for TransactionId {TransactionId}", callback.MerchantOrderId);
				return ApiExceptionResponse.Success("Payment failed. Subscription not activated.");
			}

			QueueSubscriptionConfirmation(subscriptionId);
			_logger.LogInformation("Payment {PaymentId} confirmed and subscription {SubscriptionId} activated", payment.Id, subscriptionId);
			return ApiExceptionResponse.Success("Payment processed successfully. Subscription activated.");
		}

		private void QueueSubscriptionConfirmation(Guid subscriptionId)
		{
			try
			{
				_backgroundJobs?.Enqueue<ISubscriptionService>(service =>
					service.SendSubscriptionConfirmationAsync(subscriptionId, CancellationToken.None));
			}
			catch (BackgroundJobClientException ex)
			{
				_logger.LogError(ex, "Unable to queue confirmation for committed subscription {SubscriptionId}", subscriptionId);
			}
		}

		private sealed record VerifiedCallback(string MerchantOrderId, bool Success, GatewayReceipt Receipt, string? Payload);

		public bool VerifyCallbackHmac(string data, string receivedHmac)
		{
			var calculatedHmac = ComputeHmacSHA512(data, _settings.HMAC);
			return receivedHmac.Equals(calculatedHmac, StringComparison.OrdinalIgnoreCase);
		}

		private static string DisplayStatus(PaymentStatus status, DateTime created) =>
			status == PaymentStatus.Pending && created <= DateTime.UtcNow.AddSeconds(-CheckoutSeconds)
				? PaymentStatus.Expired.ToString()
				: status.ToString();

		public async Task<Result<PaymentStatusDto>> GetPaymentStatusAsync(Guid paymentId, Guid lawyerId, CancellationToken ct)
		{
			var payment = await _unitOfWork.Repository<Payment>()
				.FirstOrDefaultAsync(x => x.Id == paymentId, ct);

			if (payment == null)
				return ApiExceptionResponse.NotFound<PaymentStatusDto>("عملية الدفع غير موجودة.");

			// Ownership check — a lawyer may only view their own payments
			if (payment.LawyerId != lawyerId)
				return ApiExceptionResponse.Unauthorized<PaymentStatusDto>("لا تملك صلاحية عرض هذه المعاملة.");

			var isSubscriptionActive = false;
			string activePlanName = string.Empty;
			if (payment.Status == PaymentStatus.Success)
			{
				var lawyerSub = await _unitOfWork.Repository<LawyerSubscription>()
					.AsQueryable()
					.Include(ls => ls.Subscription)
					.FirstOrDefaultAsync(x => x.LawyerId == payment.LawyerId && x.SubscriptionId == payment.SubscriptionId && x.IsActive && x.EndDate > DateTime.UtcNow, ct);
				isSubscriptionActive = lawyerSub != null;
				activePlanName = lawyerSub?.Subscription?.Name ?? string.Empty;
			}

			return ApiExceptionResponse.Success(new PaymentStatusDto
			{
				PaymentId = payment.Id,
				Status = DisplayStatus(payment.Status, payment.Created),
				SubscriptionActivated = isSubscriptionActive,
				ActivePlanName = activePlanName
			});
		}

		public async Task<Result<PaymentStatusDto>> GetPaymentStatusByTransactionIdAsync(string transactionId, Guid lawyerId, CancellationToken ct)
		{
			var payment = await _unitOfWork.Repository<Payment>()
				.FirstOrDefaultAsync(x => x.TransactionId == transactionId, ct);

			if (payment == null)
				return ApiExceptionResponse.NotFound<PaymentStatusDto>("عملية الدفع غير موجودة.");

			// Ownership check — a lawyer may only view their own payments
			if (payment.LawyerId != lawyerId)
				return ApiExceptionResponse.Unauthorized<PaymentStatusDto>("لا تملك صلاحية عرض هذه المعاملة.");

			var isSubscriptionActive = false;
			string activePlanName = string.Empty;
			if (payment.Status == PaymentStatus.Success)
			{
				var lawyerSub = await _unitOfWork.Repository<LawyerSubscription>()
					.AsQueryable()
					.Include(ls => ls.Subscription)
					.FirstOrDefaultAsync(x => x.LawyerId == payment.LawyerId && x.SubscriptionId == payment.SubscriptionId && x.IsActive && x.EndDate > DateTime.UtcNow, ct);
				isSubscriptionActive = lawyerSub != null;
				activePlanName = lawyerSub?.Subscription?.Name ?? string.Empty;
			}

			return ApiExceptionResponse.Success(new PaymentStatusDto
			{
				PaymentId = payment.Id,
				Status = DisplayStatus(payment.Status, payment.Created),
				SubscriptionActivated = isSubscriptionActive,
				ActivePlanName = activePlanName
			});
		}

		public async Task<Result<PagedResponse<PaymentHistoryDto>>> GetPaymentHistoryAsync(Guid lawyerId, CancellationToken ct, int pageNumber = 1, int pageSize = 20)
		{
			if (pageNumber <= 0) pageNumber = 1;
			if (pageSize > 100) pageSize = 100;
			if (pageSize <= 0) pageSize = 20;

			var query = _unitOfWork.Repository<Payment>()
				.AsQueryable()
				.AsNoTracking()
				.Where(x => x.LawyerId == lawyerId)
				.OrderByDescending(x => x.Created).ThenByDescending(x => x.Id);

			var totalCount = await query.CountAsync(ct);

			var payments = await query
				.Skip((pageNumber - 1) * pageSize)
				.Take(pageSize)
				.Select(x => new PaymentHistoryDto
				{
					PaymentId = x.Id,
					TransactionId = x.TransactionId,
					Amount = x.Amount,
					PaymentMethod = x.PaymentMethod,
					Status = DisplayStatus(x.Status, x.Created),
					CreatedAt = x.Created
				})
				.ToListAsync(ct);

			var pagedResponse = new PagedResponse<PaymentHistoryDto>(payments, pageNumber, pageSize, totalCount);

			return ApiExceptionResponse.Success(pagedResponse, "تم استرجاع سجل المدفوعات بنجاح.");
		}

		#region HMAC Helpers

		private string ComputeHmacSHA512(string data, string secret)
		{
			var keyBytes = Encoding.UTF8.GetBytes(secret);
			var dataBytes = Encoding.UTF8.GetBytes(data);
			using var hmac = new HMACSHA512(keyBytes);
			var hash = hmac.ComputeHash(dataBytes);
			return BitConverter.ToString(hash).Replace("-", "").ToLower();
		}

		private static string GetField(JsonElement el, string prop)
		{
			if (el.TryGetProperty(prop, out var val))
			{
				if (val.ValueKind == JsonValueKind.True) return "true";
				if (val.ValueKind == JsonValueKind.False) return "false";
				return val.ToString() ?? "";
			}
			return "";
		}

		private static string GetNestedField(JsonElement el, string path)
		{
			var parts = path.Split('.');
			var current = el;
			foreach (var part in parts)
			{
				if (!current.TryGetProperty(part, out current))
					return "";
			}
			if (current.ValueKind == JsonValueKind.True) return "true";
			if (current.ValueKind == JsonValueKind.False) return "false";
			return current.ToString() ?? "";
		}

		#endregion
	}
}
