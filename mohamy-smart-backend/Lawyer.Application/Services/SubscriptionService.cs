using Lawyer.Application.Common;
using Lawyer.Application.Dtos;
using Lawyer.Application.IServices;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Lawyer.Application.Services
{
	public class SubscriptionService : ISubscriptionService
	{
		private readonly IUnitOfWork _unitOfWork;
		private readonly ILogger<SubscriptionService> _logger;
		private readonly IEmailService _emailService;

		public SubscriptionService(IUnitOfWork unitOfWork, ILogger<SubscriptionService> logger, IEmailService emailService)
		{
			_unitOfWork = unitOfWork;
			_logger = logger;
			_emailService = emailService;
		}

		private static bool ValidPrice(decimal? value) => value is not decimal price ||
            (price >= 0 && price <= 21474836 && Math.Round(price, 2) == price);

        public async Task<Result<SubscriptionDto>> CreatePlanAsync(CreateSubscriptionDto dto, CancellationToken cancellationToken)
		{
			if (dto.Product is not ("AI" or "Office") || string.IsNullOrWhiteSpace(dto.Name) ||
                (dto.Product != "AI" && (dto.Price <= 0 || dto.Name.Trim() is "Free Trial" or "الباقة التجريبية")) ||
                dto.AiRequestsLimit < 0 ||
                !ValidPrice(dto.Price) || !ValidPrice(dto.YearlyPrice) || dto.DurationDays > 3650 || dto.YearlyDurationDays > 3650)
                return ApiExceptionResponse.BadRequest<SubscriptionDto>("راجع نوع الباقة والسعر والمدة والنقاط.");

            if (dto.DurationDays <= 0 || dto.Price < 0 || dto.YearlyPrice is <= 0 || dto.YearlyDurationDays is <= 0)
				return ApiExceptionResponse.BadRequest<SubscriptionDto>("راجع السعر والمدة قبل إنشاء الباقة.");

			var entity = new Subscription
			{
				Product = dto.Product,
                Name = dto.Name.Trim(),
				Features = dto.Features,
				Price = dto.Price,
				AiRequestsLimit = dto.Product == "Office" ? 0 : dto.AiRequestsLimit,
				DurationDays = dto.DurationDays,
				IsPopular = dto.IsPopular,
				ShowOnLanding = dto.ShowOnLanding,
				YearlyPrice = dto.YearlyPrice,
				YearlyDurationDays = dto.YearlyDurationDays
			};

			await _unitOfWork.Repository<Subscription>().AddAsync(entity);
			await _unitOfWork.SaveChangesAsync(cancellationToken);

			_logger.LogInformation("Subscription plan created: {Plan}", entity.Name);

			return ApiExceptionResponse.Success(new SubscriptionDto
			{
				Id = entity.Id,
				Name = entity.Name,
                Product = entity.Product,
				Price = entity.Price,
				Features = entity.Features,
				AiRequestsLimit = entity.AiRequestsLimit ?? 0,
				DurationDays = entity.DurationDays,
				IsActive = entity.IsActive,
				IsPopular = entity.IsPopular,
				ShowOnLanding = entity.ShowOnLanding,
				YearlyPrice = entity.YearlyPrice,
				YearlyDurationDays = entity.YearlyDurationDays
			}, "Plan created successfully");
		}

		public async Task<Result<List<SubscriptionDto>>> GetAllPlansAsync(bool includeInactive = false, CancellationToken cancellationToken = default)
		{
			var query = _unitOfWork.Repository<Subscription>()
				.AsQueryable()
				.AsNoTracking();

			if (!includeInactive)
			{
				query = query.Where(p => p.IsActive);
			}

			var plans = await query.ToListAsync(cancellationToken);

			var today = Subscription.BillingDay(DateTime.UtcNow);
            foreach (var offer in plans) offer.SettlePrice(today);
            var now = DateTime.UtcNow;
            var counts = includeInactive
                ? await _unitOfWork.Repository<LawyerSubscription>().AsQueryable().AsNoTracking()
                    .Where(x => x.IsActive && x.StartDate <= now && x.EndDate > now)
                    .GroupBy(x => x.SubscriptionId)
                    .Select(g => new { Id = g.Key, Count = g.Select(x => x.LawyerId).Distinct().Count() })
                    .ToDictionaryAsync(x => x.Id, x => x.Count, cancellationToken)
                : null;
            var result = plans.Select(p => new SubscriptionDto
			{
				Id = p.Id,
                ActiveSubscribers = counts?.GetValueOrDefault(p.Id),
                PriceChangeDay = includeInactive ? p.PriceChangeDay : null,
                NextPrice = includeInactive ? p.NextPrice : null,
                NextYearlyPrice = includeInactive ? p.NextYearlyPrice : null,
				Name = p.Name,
                Product = p.Product,
				Price = p.Price,
				Features = p.Features,
				AiRequestsLimit = p.AiRequestsLimit ?? 0,
				DurationDays = p.DurationDays,
				IsActive = p.IsActive,
				IsPopular = p.IsPopular,
				ShowOnLanding = p.ShowOnLanding,
				YearlyPrice = p.YearlyPrice,
				YearlyDurationDays = p.YearlyDurationDays
			}).ToList();

			return ApiExceptionResponse.Success(result , "Plan returned successfully");
		}

		public async Task<Result<PaginatedResult<SubscriptionDto>>> GetAllPlansAsync(int pageNumber, int pageSize, CancellationToken cancellationToken)
		{
			var query = _unitOfWork.Repository<Subscription>()
				.AsQueryable()
				.AsNoTracking();

			var totalCount = await query.CountAsync(cancellationToken);
			var plans = await query
				.Skip((pageNumber - 1) * pageSize)
				.Take(pageSize)
				.ToListAsync(cancellationToken);

			var today = Subscription.BillingDay(DateTime.UtcNow);
            foreach (var offer in plans) offer.SettlePrice(today);
            var items = plans.Select(p => new SubscriptionDto
			{
				Id = p.Id,
				Name = p.Name,
                Product = p.Product,
				Price = p.Price,
				Features = p.Features,
				AiRequestsLimit = p.AiRequestsLimit ?? 0,
				DurationDays = p.DurationDays,
				IsActive = p.IsActive,
				IsPopular = p.IsPopular,
				ShowOnLanding = p.ShowOnLanding,
				YearlyPrice = p.YearlyPrice,
				YearlyDurationDays = p.YearlyDurationDays
			}).ToList();

			var paginatedResult = new PaginatedResult<SubscriptionDto>
			{
				Items = items,
				TotalCount = totalCount,
				Page = pageNumber,
				PageSize = pageSize
			};

			return ApiExceptionResponse.Success(paginatedResult, "Plans returned successfully");
		}

		public async Task<Result<LawyerSubscriptionDto>> SubscribeAsync(Guid lawyerId, int subscriptionId, string billingCycle, CancellationToken cancellationToken)
		{
			var activation = await ActivateSubscriptionAsync(lawyerId, subscriptionId, billingCycle, cancellationToken);
			if (!activation.Succeeded || activation.Data is not { } newSub)
				return Result<LawyerSubscriptionDto>.Error(activation.StatusCode, activation.Message, activation.Errors);

			await SendConfirmationEmailAsync(newSub, cancellationToken);

			var plan = newSub.Subscription;
			var lawyer = newSub.Lawyer;

			var isTrial = SubscriptionPlanClassifier.IsTrial(plan);

			return ApiExceptionResponse.Success(new LawyerSubscriptionDto
			{
				LawyerId = lawyerId,
				LawyerName = lawyer.ApplicationUser?.FullName ?? string.Empty,
				LawyerSubscriptionId = newSub.Id,
				SubscriptionId = plan.Id,
				PlanName = plan.Name,
                Product = plan.Product,
				Price = plan.Price,
				IsTrial = isTrial,
				IsPaid = !isTrial,
				StartDate = newSub.StartDate,
				EndDate = newSub.EndDate,
				UsedAiRequests = newSub.UsedAiRequests,
				Limit = newSub.GetEffectiveAiRequestsLimit(),
				IsActive = true
			}, "Lawyer subscribed successfully");
		}

		public async Task<Result<LawyerSubscription>> ActivateSubscriptionAsync(Guid lawyerId, int subscriptionId, string billingCycle, CancellationToken cancellationToken)
		{
			var plan = await _unitOfWork.Repository<Subscription>().FirstOrDefaultTrackedAsync(x => x.Id == subscriptionId, cancellationToken);
			if (plan == null || !plan.IsActive)
				return ApiExceptionResponse.NotFound<LawyerSubscription>("Plan not found");

			var isYearly = billingCycle?.ToLower() == "yearly";

			if (plan.DurationDays <= 0 || plan.Price < 0 || (isYearly && plan.YearlyDurationDays is <= 0))
				return ApiExceptionResponse.BadRequest<LawyerSubscription>("مدة الباقة أو سعرها غير صالح.");

			if (isYearly && plan.YearlyPrice is null or <= 0)
				return ApiExceptionResponse.BadRequest<LawyerSubscription>("Yearly billing is not available for this plan");

			var lawyer = await _unitOfWork.Repository<Core.Models.Lawyer>()
				.FirstOrDefaultTrackedAsync(x => x.Id == lawyerId, cancellationToken, x => x.ApplicationUser);

			if (lawyer == null)
				return ApiExceptionResponse.NotFound<LawyerSubscription>("Lawyer not found");

			if (SubscriptionPlanClassifier.IsTrial(plan))
			{
				var existingTrialSub = await _unitOfWork.Repository<LawyerSubscription>()
					.AsQueryable()
					.IgnoreQueryFilters()
					.Include(ls => ls.Subscription)
					.FirstOrDefaultAsync(ls => ls.LawyerId == lawyerId && (ls.Subscription.Price <= 0 || ls.Subscription.Name == SubscriptionPlanClassifier.TrialPlanName || ls.Subscription.Name == SubscriptionPlanClassifier.LegacyTrialPlanName), cancellationToken);

				if (existingTrialSub != null)
				{
					return ApiExceptionResponse.BadRequest<LawyerSubscription>("لا يمكن الاشتراك في الباقة التجريبية أكثر من مرة.");
				}
			}

			var office = plan.Product == "Office";
            var current = await _unitOfWork.Repository<LawyerSubscription>()
                .FirstOrDefaultTrackedAsync(x => x.LawyerId == lawyerId && x.IsActive &&
                    (x.Subscription.Product == "Office") == office, cancellationToken);

			if (current != null)
			{
				current.IsActive = false;
				await _unitOfWork.Repository<LawyerSubscription>().Update(current);
			}

			var durationDays = isYearly ? (plan.YearlyDurationDays ?? 365) : plan.DurationDays;

			var now = DateTime.UtcNow;
			var newSub = new LawyerSubscription
			{
				LawyerId = lawyerId,
				Lawyer = lawyer,
				SubscriptionId = subscriptionId,
				Subscription = plan,
				UsedAiRequests = 0,
				StartDate = now,
				EndDate = (office && current?.EndDate > now ? current.EndDate : now).AddDays(durationDays),
				IsActive = true
			};

			await _unitOfWork.Repository<LawyerSubscription>().AddAsync(newSub);
			await _unitOfWork.SaveChangesAsync(cancellationToken);

			return ApiExceptionResponse.Success(newSub);
		}

		public async Task SendSubscriptionConfirmationAsync(Guid subscriptionId, CancellationToken cancellationToken)
		{
			var subscription = await _unitOfWork.Repository<LawyerSubscription>()
				.AsQueryable()
				.IgnoreQueryFilters()
				.AsNoTracking()
				.Include(x => x.Subscription)
				.Include(x => x.Lawyer)
				.ThenInclude(x => x.ApplicationUser)
				.FirstOrDefaultAsync(x => x.Id == subscriptionId, cancellationToken);

			if (subscription != null)
				await SendConfirmationEmailAsync(subscription, cancellationToken);
		}

		private async Task SendConfirmationEmailAsync(LawyerSubscription subscription, CancellationToken cancellationToken)
		{
			var user = subscription.Lawyer.ApplicationUser;
			if (string.IsNullOrEmpty(user?.Email))
				return;

			var plan = subscription.Subscription;
			var emailContent = $@"
                    <h2>تأكيد تفعيل الاشتراك 🌟</h2>
                    <p>مرحباً <strong>{user.FullName}</strong>،</p>
                    <p>تم تفعيل اشتراكك في باقة <strong>{plan.Name}</strong> بنجاح.</p>
                    <p>نتمنى لك تجربة استثنائية مع محامي سمارت. إليك تفاصيل اشتراكك:</p>
                    <div style=""background-color: #FBFAE8; border-radius: 12px; padding: 24px; margin: 24px 0; border: 1px solid rgba(239, 149, 10, 0.2);"">
                        <div style=""margin-bottom: 12px;""><strong style=""color: #1B1B1B;"">اسم الباقة:</strong> {plan.Name}</div>
                        <div style=""margin-bottom: 12px;""><strong style=""color: #1B1B1B;"">تاريخ البدء:</strong> {subscription.StartDate:yyyy-MM-dd}</div>
                        <div style=""margin-bottom: 12px;""><strong style=""color: #1B1B1B;"">تاريخ الانتهاء:</strong> {subscription.EndDate:yyyy-MM-dd}</div>
                        <div style=""margin-bottom: 0;""><strong style=""color: #1B1B1B;"">الخدمة:</strong> {(plan.Product == "Office" ? "إدارة المكتب" : $"{plan.AiRequestsLimit} نقطة ذكاء اصطناعي")}</div>
                    </div>
                    <p>يمكنك الآن البدء في استخدام مميزات باقتك.</p>
                ";

			await _emailService.SendEmailAsync(
				user.Email,
				"تأكيد الاشتراك في الباقة - محامي سمارت",
				EmailTemplateBuilder.BuildEmailTemplate("تأكيد الاشتراك في الباقة", emailContent),
				"SubscriptionConfirmation",
				subscription.Id.ToString(),
				user.Id,
				"subscription-confirmation",
				"subscription-activation",
				cancellationToken);
		}

		public async Task<Result<LawyerSubscriptionDto>> GetLawyerPlanAsync(Guid lawyerId, CancellationToken cancellationToken)
		{
			var sub = await _unitOfWork.Repository<LawyerSubscription>()
				.FirstOrDefaultAsync(x => x.LawyerId == lawyerId && x.IsActive && x.Subscription.Product != "Office", cancellationToken ,x=>x.Subscription);

			if (sub == null)
				return ApiExceptionResponse.NotFound<LawyerSubscriptionDto>("No active subscription found");

			var isTrial = SubscriptionPlanClassifier.IsTrial(sub.Subscription);

			return ApiExceptionResponse.Success(new LawyerSubscriptionDto
			{
				LawyerId = lawyerId,
				LawyerSubscriptionId = sub.Id,
				SubscriptionId = sub.SubscriptionId,
				PlanName = sub.Subscription.Name,
                Product = sub.Subscription.Product,
				Price = sub.Subscription.Price,
				IsTrial = isTrial,
				IsPaid = !isTrial,
				StartDate = DateTime.SpecifyKind(sub.StartDate, DateTimeKind.Utc),
				EndDate = DateTime.SpecifyKind(sub.EndDate, DateTimeKind.Utc),
				UsedAiRequests = await ResolveUsedAiRequestsAsync(sub, cancellationToken),
				Limit = sub.GetEffectiveAiRequestsLimit(),
				IsActive = sub.IsActive && sub.EndDate > DateTime.UtcNow
			});
		}

		public async Task<Result<LawyerSubscriptionDto>> UpgradeSubscriptionAsync(Guid lawyerId, int newSubscriptionId, string billingCycle, CancellationToken cancellationToken)
		{
			var currentSub = await _unitOfWork.Repository<LawyerSubscription>()
				.FirstOrDefaultAsync(x => x.LawyerId == lawyerId && x.IsActive && x.Subscription.Product != "Office", cancellationToken, x => x.Subscription);

			if (currentSub == null)
				return ApiExceptionResponse.BadRequest<LawyerSubscriptionDto>("No active subscription to upgrade");

			var newPlan = await _unitOfWork.Repository<Subscription>().GetByIdAsync(newSubscriptionId);
			if (newPlan == null)
				return ApiExceptionResponse.NotFound<LawyerSubscriptionDto>("Plan not found");

			if (newPlan.Price > 0 || newPlan.Product != "AI")
                return ApiExceptionResponse.BadRequest<LawyerSubscriptionDto>("استخدم صفحة الدفع لتفعيل الباقة.");
            if (newPlan.Price <= currentSub.Subscription.Price)
				return ApiExceptionResponse.BadRequest<LawyerSubscriptionDto>("New plan must be higher than current plan");

			return await SubscribeAsync(lawyerId, newSubscriptionId, billingCycle, cancellationToken);
		}







		public async Task<Result<List<LawyerSubscriptionDto>>> GetLawyersPlanAsync(bool? isActive, bool? isPaid, CancellationToken cancellationToken, Guid? recordId = null, bool recentOnly = false)
		{
			IQueryable<LawyerSubscription> query = _unitOfWork.Repository<LawyerSubscription>()
				.AsQueryable()
				.AsNoTracking()
				.Include(x => x.Subscription);

			var now = DateTime.UtcNow;
			if (recordId.HasValue) query = query.Where(x => x.Id == recordId.Value);
			if (isActive.HasValue)
				query = query.Where(x => (x.IsActive && x.EndDate > now) == isActive.Value);

			if (isPaid.HasValue)
			{
				query = isPaid.Value
					? query.Where(x => x.Subscription.Price > 0 && x.Subscription.Name != SubscriptionPlanClassifier.TrialPlanName && x.Subscription.Name != SubscriptionPlanClassifier.LegacyTrialPlanName)
					: query.Where(x => x.Subscription.Price <= 0 || x.Subscription.Name == SubscriptionPlanClassifier.TrialPlanName || x.Subscription.Name == SubscriptionPlanClassifier.LegacyTrialPlanName);
			}

			query = query.OrderByDescending(x => x.StartDate).ThenByDescending(x => x.Id);
			if (recentOnly) query = query.Take(5);
			var subscriptions = await query
				.Include(x => x.Lawyer)
					.ThenInclude(l => l.ApplicationUser)
				.ToListAsync(cancellationToken);

			var result = subscriptions.Select(sub => new LawyerSubscriptionDto
			{
				LawyerId = sub.LawyerId,
				LawyerName = sub.Lawyer.ApplicationUser.FullName,
				LawyerSubscriptionId = sub.Id,
				SubscriptionId = sub.SubscriptionId,
				PlanName = sub.Subscription.Name,
                Product = sub.Subscription.Product,
				Price = sub.Subscription.Price,
				IsTrial = SubscriptionPlanClassifier.IsTrial(sub.Subscription),
				IsPaid = SubscriptionPlanClassifier.IsPaid(sub.Subscription),
				StartDate = DateTime.SpecifyKind(sub.StartDate, DateTimeKind.Utc),
				EndDate = DateTime.SpecifyKind(sub.EndDate, DateTimeKind.Utc),
				UsedAiRequests = sub.UsedAiRequests,
				Limit = sub.GetEffectiveAiRequestsLimit(),
				IsActive = sub.IsActive && sub.EndDate > now
			}).ToList();

			return ApiExceptionResponse.Success(result, "Lawyers plans retrieved successfully");
		}

		private async Task<int> ResolveUsedAiRequestsAsync(LawyerSubscription subscription, CancellationToken cancellationToken)
		{
			var used = await AiPointAccountingService.ReadUsedPointsAsync(
				_unitOfWork.Repository<AiPointTransaction>().AsQueryable(), new[] { subscription.Id }, cancellationToken);
			return used.TryGetValue(subscription.Id, out var points) ? points : subscription.UsedAiRequests;
		}

		public async Task<bool> CheckAiRequestAvailability(Guid lawyerId, CancellationToken cancellationToken = default)
		{
			var subscription = await _unitOfWork.Repository<LawyerSubscription>()
				.FirstOrDefaultAsync(x => x.LawyerId == lawyerId && x.IsActive && x.Subscription.Product != "Office", cancellationToken , x=>x.Subscription);

			if (subscription == null)
				return false;

			// Expired plan check
			if (subscription.EndDate < DateTime.UtcNow)
			{
				subscription.IsActive = false;
				await _unitOfWork.Repository<LawyerSubscription>().Update(subscription);
				await _unitOfWork.SaveChangesAsync(cancellationToken);
				return false;
			}

			// Check available requests
			return await ResolveUsedAiRequestsAsync(subscription, cancellationToken) < subscription.GetEffectiveAiRequestsLimit();
		}




		public async Task<Result<SubscriptionDto>> EditPlanAsync(int id, UpdateSubscriptionDto dto, CancellationToken cancellationToken)
		{
			var plan = await _unitOfWork.Repository<Subscription>().GetByIdAsync(id);
			if (plan == null)
				return ApiExceptionResponse.NotFound<SubscriptionDto>("Plan not found");

			if (dto.DurationDays is <= 0 || dto.Price is < 0 || dto.YearlyPrice is <= 0 || dto.YearlyDurationDays is <= 0)
				return ApiExceptionResponse.BadRequest<SubscriptionDto>("راجع السعر والمدة قبل حفظ الباقة.");

			if (!ValidPrice(dto.Price) || !ValidPrice(dto.YearlyPrice) || dto.DurationDays > 3650 || dto.YearlyDurationDays > 3650 ||
                (plan.Product != "AI" && (dto.Price <= 0 || dto.Name?.Trim() is "Free Trial" or "الباقة التجريبية")))
                return ApiExceptionResponse.BadRequest<SubscriptionDto>("راجع السعر والمدة والنقاط.");
            var today = Subscription.BillingDay(DateTime.UtcNow);
            plan.SettlePrice(today);
            if (dto.ChangeSchedule && dto.PriceChangeDay is DateOnly scheduled &&
                (scheduled <= today || (dto.Price ?? plan.Price) <= 0 ||
                 (dto.NextPrice == null && dto.NextYearlyPrice == null) ||
                 dto.NextPrice is <= 0 || dto.NextYearlyPrice is <= 0 ||
                 !ValidPrice(dto.NextPrice) || !ValidPrice(dto.NextYearlyPrice) ||
                 (dto.NextYearlyPrice.HasValue && (dto.YearlyPriceSpecified ? dto.YearlyPrice : plan.YearlyPrice) == null)))
                return ApiExceptionResponse.BadRequest<SubscriptionDto>("اختر يومًا مقبلًا وسعرًا موجبًا لمدة متاحة.");
            if (dto.ChangeSchedule)
            {
                plan.PriceChangeDay = dto.PriceChangeDay;
                plan.NextPrice = dto.PriceChangeDay.HasValue ? dto.NextPrice : null;
                plan.NextYearlyPrice = dto.PriceChangeDay.HasValue ? dto.NextYearlyPrice : null;
            }
            if (plan.PriceChangeDay.HasValue && (dto.Price == 0 || (dto.YearlyPriceSpecified && dto.YearlyPrice == null && plan.NextYearlyPrice != null)))
                return ApiExceptionResponse.BadRequest<SubscriptionDto>("ألغِ جدولة السعر قبل تعطيل المدة.");
            if (dto.Name != null) plan.Name = dto.Name.Trim();
			if (dto.Features != null) plan.Features = dto.Features;
			if (dto.Price.HasValue) plan.Price = dto.Price.Value;
			if (dto.AiRequestsLimit.HasValue) plan.AiRequestsLimit = plan.Product == "Office" ? 0 : dto.AiRequestsLimit.Value;
			if (dto.DurationDays.HasValue) plan.DurationDays = dto.DurationDays.Value;
			if (dto.IsActive.HasValue) plan.IsActive = dto.IsActive.Value;
			if (dto.IsPopular.HasValue) plan.IsPopular = dto.IsPopular.Value;
			if (dto.ShowOnLanding.HasValue) plan.ShowOnLanding = dto.ShowOnLanding.Value;
			if (dto.YearlyPriceSpecified) plan.YearlyPrice = dto.YearlyPrice;
			if (dto.YearlyDurationDays.HasValue) plan.YearlyDurationDays = dto.YearlyDurationDays.Value;

			await _unitOfWork.Repository<Subscription>().Update(plan);
			await _unitOfWork.SaveChangesAsync(cancellationToken);

			_logger.LogInformation("Subscription plan updated: {Plan}", plan.Name);

			return ApiExceptionResponse.Success(new SubscriptionDto
			{
				Id = plan.Id,
                PriceChangeDay = plan.PriceChangeDay, NextPrice = plan.NextPrice, NextYearlyPrice = plan.NextYearlyPrice,
				Name = plan.Name,
                Product = plan.Product,
				Price = plan.Price,
				Features = plan.Features,
				AiRequestsLimit = plan.AiRequestsLimit ?? 0,
				DurationDays = plan.DurationDays,
				IsActive = plan.IsActive,
				IsPopular = plan.IsPopular,
				ShowOnLanding = plan.ShowOnLanding,
				YearlyPrice = plan.YearlyPrice,
				YearlyDurationDays = plan.YearlyDurationDays
			}, "Plan updated successfully");
		}

		public async Task<Result<LawyerSubscriptionDto>> EditLawyerSubscriptionAsync(Guid lawyerSubscriptionId, CancellationToken cancellationToken)
		{
			var sub = await _unitOfWork.Repository<LawyerSubscription>()
				.FirstOrDefaultAsync(x => x.Id == lawyerSubscriptionId, cancellationToken, x => x.Subscription, x => x.Lawyer);

			if (sub == null)
				return ApiExceptionResponse.NotFound<LawyerSubscriptionDto>("Lawyer subscription not found");

			var lawyer = await _unitOfWork.Repository<Core.Models.Lawyer>()
				.FirstOrDefaultAsync(x => x.Id == sub.LawyerId, cancellationToken, x => x.ApplicationUser);

			if (!sub.IsActive && (sub.EndDate <= DateTime.UtcNow ||
                await _unitOfWork.Repository<LawyerSubscription>().AnyAsync(x => x.LawyerId == sub.LawyerId &&
                x.IsActive && x.EndDate > DateTime.UtcNow && x.Subscription.Product == sub.Subscription.Product, cancellationToken)))
                return ApiExceptionResponse.BadRequest<LawyerSubscriptionDto>("الاشتراك منتهي أو توجد باقة سارية لنفس الخدمة.");
            sub.IsActive = !sub.IsActive;
			await _unitOfWork.Repository<LawyerSubscription>().Update(sub);
			await _unitOfWork.SaveChangesAsync(cancellationToken);

			_logger.LogInformation("Lawyer subscription {Id} toggled IsActive to {IsActive}", lawyerSubscriptionId, sub.IsActive);

			return ApiExceptionResponse.Success(new LawyerSubscriptionDto
			{
				LawyerId = sub.LawyerId,
				LawyerName = lawyer?.ApplicationUser?.FullName ?? string.Empty,
				LawyerSubscriptionId = sub.Id,
				SubscriptionId = sub.SubscriptionId,
				PlanName = sub.Subscription.Name,
                Product = sub.Subscription.Product,
				StartDate = DateTime.SpecifyKind(sub.StartDate, DateTimeKind.Utc),
				EndDate = DateTime.SpecifyKind(sub.EndDate, DateTimeKind.Utc),
				UsedAiRequests = sub.UsedAiRequests,
				Limit = sub.GetEffectiveAiRequestsLimit(),
				IsActive = sub.IsActive && sub.EndDate > DateTime.UtcNow
			}, $"Lawyer subscription {(sub.IsActive ? "activated" : "deactivated")} successfully");
		}

		public async Task<Result<string>> UseAiRequestAsync(Guid lawyerId, CancellationToken cancellationToken = default)
		{
			// Legacy pre-charge path. Chargeable AI job flows must use IAiPointAccountingService
			// so points are deducted only after a usable AI result is produced.
			var subscription = await _unitOfWork.Repository<LawyerSubscription>()
					.FirstOrDefaultAsync(x => x.LawyerId == lawyerId && x.IsActive && x.Subscription.Product != "Office", cancellationToken, x => x.Subscription);

			if (subscription == null)
				return ApiExceptionResponse.BadRequest<string>("No active subscription found. Please subscribe to a plan to use AI features.");

			if (subscription.EndDate < DateTime.UtcNow)
			{
				subscription.IsActive = false;
				await _unitOfWork.Repository<LawyerSubscription>().Update(subscription);
				await _unitOfWork.SaveChangesAsync(cancellationToken);
				return ApiExceptionResponse.BadRequest<string>("Your subscription has expired. Please subscribe again to continue using AI features.");
			}

			var limit = subscription.GetEffectiveAiRequestsLimit();

			var rowsAffected = await _unitOfWork.ExecuteSqlRawAsync(
				"UPDATE LawyerSubscriptions SET UsedAiRequests = UsedAiRequests + 1 WHERE Id = {0} AND IsActive = 1 AND UsedAiRequests < {1}",
				new object[] { subscription.Id, limit },
				cancellationToken);

			if (rowsAffected == 0)
				return ApiExceptionResponse.BadRequest<string>("Your AI usage limit has been reached for this plan. Please subscribe again to continue using AI features.");

			_logger.LogInformation("Lawyer {LawyerId} used an AI request. ({Used}/{Limit})",
				lawyerId, subscription.UsedAiRequests + 1, limit);

			return ApiExceptionResponse.Success("AI request recorded successfully.");
		}

		/// <summary>
		/// Archive a plan (soft-delete). Blocked if plan has any active lawyer subscriptions.
		/// </summary>
		public async Task<Result<bool>> ArchivePlanAsync(int planId, CancellationToken cancellationToken)
		{
			var plan = await _unitOfWork.Repository<Subscription>().GetByIdAsync(planId);
			if (plan == null)
				return ApiExceptionResponse.NotFound<bool>("Plan not found");

			if (!plan.IsActive)
				return ApiExceptionResponse.BadRequest<bool>("Plan is already archived");

			// We allow archiving the plan even if there are active subscribers.
			// This simply hides the plan from the store (IsActive = false)
			// while existing active LawyerSubscription records continue to function normally.

			plan.IsActive = false;
			await _unitOfWork.Repository<Subscription>().Update(plan);
			await _unitOfWork.SaveChangesAsync(cancellationToken);

			_logger.LogInformation("Subscription plan archived: {PlanId} - {PlanName}", planId, plan.Name);

			return ApiExceptionResponse.Success(true, "Plan archived successfully");
		}

		/// <summary>
		/// Restore an archived subscription plan (make it active again).
		/// </summary>
		public async Task<Result<bool>> RestorePlanAsync(int planId, CancellationToken cancellationToken)
		{
			var plan = await _unitOfWork.Repository<Subscription>().GetByIdAsync(planId);
			if (plan == null)
				return ApiExceptionResponse.NotFound<bool>("Plan not found");

			if (plan.IsActive)
				return ApiExceptionResponse.BadRequest<bool>("Plan is already active");

			plan.IsActive = true;
			await _unitOfWork.Repository<Subscription>().Update(plan);
			await _unitOfWork.SaveChangesAsync(cancellationToken);

			_logger.LogInformation("Subscription plan restored: {PlanId} - {PlanName}", planId, plan.Name);

			return ApiExceptionResponse.Success(true, "Plan restored successfully");
		}

		/// <summary>
		/// Background job task to find active lawyer subscriptions that have ended, and mark them inactive.
		/// </summary>
		public async Task<Result<int>> ExpireExpiredSubscriptionsAsync(CancellationToken cancellationToken = default)
		{
			var expiredSubscriptions = await _unitOfWork.Repository<LawyerSubscription>()
				.AsQueryable()
				.Where(s => s.IsActive && s.EndDate < DateTime.UtcNow)
				.ToListAsync(cancellationToken);

			if (expiredSubscriptions.Any())
			{
				foreach (var sub in expiredSubscriptions)
				{
					sub.IsActive = false;
					await _unitOfWork.Repository<LawyerSubscription>().Update(sub);
					_logger.LogInformation("Expired subscription for Lawyer {LawyerId}, Subscription {SubscriptionId}. End date was {EndDate}", sub.LawyerId, sub.SubscriptionId, sub.EndDate);
				}
				await _unitOfWork.SaveChangesAsync(cancellationToken);
			}

			return ApiExceptionResponse.Success(expiredSubscriptions.Count, $"{expiredSubscriptions.Count} expired subscriptions deactivated successfully.");
		}

		public async Task<Result<List<SubscriptionDto>>> GetLandingPlansAsync(CancellationToken cancellationToken)
		{
			var sellOffice = await _unitOfWork.Repository<OfficePolicy>()
                .AnyAsync(p => p.Id == 1 && p.RequireSubscription, cancellationToken);
            var plans = await _unitOfWork.Repository<Subscription>()
				.AsQueryable()
				.AsNoTracking()
				.Where(p => p.ShowOnLanding && p.IsActive && (sellOffice || p.Product != "Office"))
				.ToListAsync(cancellationToken);

			var today = Subscription.BillingDay(DateTime.UtcNow);
            foreach (var offer in plans) offer.SettlePrice(today);
            var result = plans.OrderBy(p => p.Price).Select(p => new SubscriptionDto
			{
				Id = p.Id,
				Name = p.Name,
                Product = p.Product,
				Price = p.Price,
				Features = p.Features,
				AiRequestsLimit = p.AiRequestsLimit ?? 0,
				DurationDays = p.DurationDays,
				IsActive = p.IsActive,
				IsPopular = p.IsPopular,
				ShowOnLanding = p.ShowOnLanding,
				YearlyPrice = p.YearlyPrice,
				YearlyDurationDays = p.YearlyDurationDays
			}).ToList();

			return ApiExceptionResponse.Success(result, "Landing plans returned successfully");
		}

	}

}
