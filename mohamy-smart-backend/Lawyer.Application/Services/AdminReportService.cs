using Lawyer.Application.Common;
using Lawyer.Application.Dtos.AdminReport;
using Lawyer.Application.IServices;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using System.Globalization;

namespace Lawyer.Application.Services
{
	public class AdminReportService : IAdminReportService
	{
		private readonly IUnitOfWork _unitOfWork;
		private readonly ILogger<AdminReportService> _logger;

		public AdminReportService(IUnitOfWork unitOfWork, ILogger<AdminReportService> logger)
		{
			_unitOfWork = unitOfWork;
			_logger = logger;
		}

	public async Task<Result<LawyersReportDto>> GetLawyersReportAsync(CancellationToken cancellationToken)
	{
		var query = _unitOfWork.Repository<Core.Models.Lawyer>()
			.AsQueryable()
			.AsNoTracking()
			.Include(l => l.ApplicationUser);

		var total = await query.CountAsync(cancellationToken);
		var active = await query.CountAsync(l => l.IsActive, cancellationToken);

		var recentRegistrations = await query
			.OrderByDescending(l => l.Created)
			.Take(10)
			.Select(l => new RecentLawyerDto
			{
				Id = l.Id,
				Name = l.ApplicationUser.FullName,
				JoinedAt = l.Created
			})
			.ToListAsync(cancellationToken);

		var now = DateTime.UtcNow;

		var activeTrialSubscribers = await _unitOfWork.Repository<LawyerSubscription>()
			.AsQueryable()
			.AsNoTracking()
			.Where(s => s.IsActive && s.EndDate > now && (s.Subscription.Price <= 0 || s.Subscription.Name == SubscriptionPlanClassifier.TrialPlanName || s.Subscription.Name == SubscriptionPlanClassifier.LegacyTrialPlanName))
			.Select(s => s.LawyerId)
			.Distinct()
			.CountAsync(cancellationToken);

		var activePaidSubscribers = await _unitOfWork.Repository<LawyerSubscription>()
			.AsQueryable()
			.AsNoTracking()
			.Where(s => s.IsActive && s.EndDate > now && s.Subscription.Price > 0 && s.Subscription.Name != SubscriptionPlanClassifier.TrialPlanName && s.Subscription.Name != SubscriptionPlanClassifier.LegacyTrialPlanName)
			.Select(s => s.LawyerId)
			.Distinct()
			.CountAsync(cancellationToken);

		var expiredSubscribers = await _unitOfWork.Repository<LawyerSubscription>()
			.AsQueryable().AsNoTracking()
			.GroupBy(s => s.LawyerId)
			.Where(g => !g.Any(s => s.IsActive && s.EndDate > now))
			.CountAsync(cancellationToken);

		var dto = new LawyersReportDto
		{
			TotalLawyers = total,
			TotalActive = active,
			TotalInactive = total - active,
			ActiveTrialSubscribers = activeTrialSubscribers,
			ActivePaidSubscribers = activePaidSubscribers,
			ExpiredSubscribers = expiredSubscribers,
			RecentRegistrations = recentRegistrations
		};

		_logger.LogInformation("Lawyers report generated: Total={Total}, Active={Active}, ActiveTrialSubscribers={ActiveTrialSubscribers}, ActivePaidSubscribers={ActivePaidSubscribers}, ExpiredSubscribers={ExpiredSubscribers}", 
			total, active, activeTrialSubscribers, activePaidSubscribers, expiredSubscribers);

		return ApiExceptionResponse.Success(dto, "Lawyers report generated successfully");
	}

	public async Task<Result<SubscriptionsReportDto>> GetSubscriptionsReportAsync(int pageNumber, int pageSize, CancellationToken cancellationToken)
	{
		var query = _unitOfWork.Repository<LawyerSubscription>()
			.AsQueryable()
			.AsNoTracking()
			.Include(x => x.Subscription);

		var now = DateTime.UtcNow;
		var plans = await query.GroupBy(s => new { s.Subscription.Name, s.Subscription.Price })
			.Select(g => new {
				g.Key.Name, g.Key.Price, Count = g.Count(),
				Active = g.Count(s => s.IsActive && s.EndDate > now)
			}).ToListAsync(cancellationToken);
		var paid = plans.Where(p => p.Price > 0 && p.Name != SubscriptionPlanClassifier.TrialPlanName
			&& p.Name != SubscriptionPlanClassifier.LegacyTrialPlanName).ToList();
		var total = plans.Sum(p => p.Count);
		var active = plans.Sum(p => p.Active);
		var totalPaid = paid.Sum(p => p.Count);
		var activePaid = paid.Sum(p => p.Active);
		var totalTrial = total - totalPaid;
		var countPerPlan = plans.GroupBy(p => p.Name)
			.Select(g => new PlanCountDto { PlanName = g.Key, Count = g.Sum(p => p.Count) })
			.ToList();

		var paymentQuery = _unitOfWork.Repository<Payment>()
			.AsQueryable()
			.AsNoTracking()
			.Where(p => p.Status == PaymentStatus.Success);

		var totalRevenue = await paymentQuery.SumAsync(p => p.Amount, cancellationToken);
		var churned = total - active;
		
		var totalPaymentsCount = await paymentQuery.CountAsync(cancellationToken);
		
		var payments = await paymentQuery
			.OrderByDescending(p => p.Created).ThenByDescending(p => p.Id)
			.Skip((pageNumber - 1) * pageSize)
			.Take(pageSize)
			.ToListAsync(cancellationToken);

		var ledgerList = payments.Select(p => new SubscriptionLedgerDto
		{
			TransactionId = p.TransactionId,
			Amount = p.Amount,
			Date = p.Created,
			Status = p.Status.ToString()
		}).ToList();
		
		var pagedLedger = new Lawyer.Application.Models.PaginatedList<SubscriptionLedgerDto>(ledgerList, totalPaymentsCount, pageNumber, pageSize);

		var dto = new SubscriptionsReportDto
		{
			TotalSubscriptions = total,
			TotalActive = active,
			TotalInactive = total - active,
			TotalPaid = totalPaid,
			ActivePaid = activePaid,
			TotalTrial = totalTrial,
			CountPerPlan = countPerPlan,
			TotalRevenue = totalRevenue,
			ChurnedSubscriptions = churned,
			Ledger = pagedLedger
		};

		_logger.LogInformation("Subscriptions report generated: Total={Total}, Active={Active}, Revenue={Revenue}", total, active, totalRevenue);

		return ApiExceptionResponse.Success(dto, "Subscriptions report generated successfully");
	}

		public async Task<Result<AccountMessagingAuditDto>> GetAccountMessagingAuditAsync(CancellationToken cancellationToken)
		{
			var otpQuery = _unitOfWork.Repository<Otp>()
				.AsQueryable()
				.AsNoTracking()
				.Include(o => o.User);

			var recentOtps = await otpQuery.OrderByDescending(o => o.Created).Take(100).ToListAsync(cancellationToken);

			var emailQuery = _unitOfWork.Repository<AccountEmailEvent>()
				.AsQueryable()
				.AsNoTracking()
				.Include(e => e.User);

			var recentEmails = await emailQuery.OrderByDescending(e => e.SentAtUtc ?? DateTime.MinValue).Take(100).ToListAsync(cancellationToken);

			var otpBaseQuery = _unitOfWork.Repository<Otp>()
				.AsQueryable()
				.AsNoTracking();

			var emailBaseQuery = _unitOfWork.Repository<AccountEmailEvent>()
				.AsQueryable()
				.AsNoTracking();

			var dto = new AccountMessagingAuditDto
			{
				TotalOtpIssued = await otpBaseQuery.CountAsync(cancellationToken),
				TotalOtpVerified = await otpBaseQuery.CountAsync(o => o.ConsumedAtUtc != null && o.IsVerified, cancellationToken),
				TotalOtpFailed = await otpBaseQuery.CountAsync(o => o.InvalidatedAtUtc != null, cancellationToken),
				TotalOtpLockedOut = await otpBaseQuery.CountAsync(o => o.FailureReason == "AttemptLimitExceeded", cancellationToken),
				TotalEmailsSent = await emailBaseQuery.CountAsync(e => e.DeliveryStatus == "Sent", cancellationToken),
				TotalEmailsFailed = await emailBaseQuery.CountAsync(e => e.DeliveryStatus == "Failed", cancellationToken),
				RecentOtpEvents = recentOtps.Select(o => new OtpAuditEntryDto
				{
					Id = o.Id,
					UserName = o.User?.FullName ?? string.Empty,
					Purpose = o.Type.ToString(),
					DeliveryChannel = o.DeliveryChannel,
					MaskedDestination = o.MaskedDestination,
					Status = o.ConsumedAtUtc != null ? "Consumed"
						: o.InvalidatedAtUtc != null ? "Invalidated"
						: o.ExpirationDate < DateTime.UtcNow ? "Expired"
						: "Active",
					AttemptCount = o.AttemptCount,
					IssuedAtUtc = o.Created,
					ConsumedAtUtc = o.ConsumedAtUtc,
					FailureReason = o.FailureReason
				}).ToList(),
				RecentEmailEvents = recentEmails.Select(e => new EmailAuditEntryDto
				{
					Id = e.Id,
					RecipientEmail = e.RecipientEmail,
					EventType = e.EventType,
					DeliveryStatus = e.DeliveryStatus,
					SentAtUtc = e.SentAtUtc,
					FailureReasonCategory = e.FailureReasonCategory,
					TriggeredBy = e.TriggeredBy
				}).ToList()
			};

			_logger.LogInformation("Account messaging audit generated: OTPs={TotalOtps}, Emails={TotalEmails}", dto.TotalOtpIssued, dto.TotalEmailsSent + dto.TotalEmailsFailed);

			return ApiExceptionResponse.Success(dto, "Account messaging audit generated successfully");
		}

		public async Task<Result<RevenueReportDto>> GetRevenueReportAsync(ReportPeriod period, CancellationToken cancellationToken)
		{
			var receipts = await _unitOfWork.Repository<Payment>().AsQueryable().AsNoTracking()
				.Where(p => p.Status == PaymentStatus.Success)
				// Aggregate UTC hours in SQL before assigning Cairo periods (including ISO weeks).
				.GroupBy(p => new { p.Created.Year, p.Created.Month, p.Created.Day, p.Created.Hour })
				.Select(g => new { g.Key.Year, g.Key.Month, g.Key.Day, g.Key.Hour, Amount = g.Sum(p => p.Amount) })
				.ToListAsync(cancellationToken);
			var cairo = TimeZoneInfo.FindSystemTimeZoneById("Africa/Cairo");
			string PeriodLabel(DateTime timestamp)
			{
				var local = TimeZoneInfo.ConvertTimeFromUtc(timestamp, cairo);
				return period switch
				{
					ReportPeriod.Weekly => $"{ISOWeek.GetYear(local)}-W{ISOWeek.GetWeekOfYear(local):D2}",
					ReportPeriod.Yearly => local.ToString("yyyy", CultureInfo.InvariantCulture),
					_ => local.ToString("yyyy-MM", CultureInfo.InvariantCulture)
				};
			}

			var dataPoints = receipts.GroupBy(p => PeriodLabel(new DateTime(p.Year, p.Month, p.Day, p.Hour, 0, 0, DateTimeKind.Utc)))
				.OrderBy(g => g.Key)
				.Select(g => new RevenueDataPointDto { Label = g.Key, Amount = g.Sum(p => p.Amount) })
				.ToList();
			var currentPeriod = PeriodLabel(DateTime.UtcNow);
			var totalRevenue = receipts.Sum(p => p.Amount);
			var dto = new RevenueReportDto
			{
				TotalRevenue = totalRevenue,
				CurrentPeriodRevenue = dataPoints.FirstOrDefault(p => p.Label == currentPeriod)?.Amount ?? 0,
				DataPoints = dataPoints
			};

			_logger.LogInformation("Revenue report generated: TotalRevenue={Revenue}, Period={Period}", totalRevenue, period);

			return ApiExceptionResponse.Success(dto, "Revenue report generated successfully");
		}

		public async Task<Result<Lawyer.Application.Models.PaginatedList<LawyerCasesStatsDto>>> GetLawyersCasesStatsAsync(
			int pageNumber,
			int pageSize,
			string? search,
			CancellationToken cancellationToken)
		{
			var query = _unitOfWork.Repository<Core.Models.Lawyer>()
				.AsQueryable()
				.AsNoTracking()
				.Include(l => l.ApplicationUser)
				.Select(l => new LawyerCasesStatsDto
				{
					UserId = l.ApplicationUserId,
					LawyerId = l.Id,
					FullName = l.ApplicationUser.FullName,
					PhoneNumber = l.ApplicationUser.PhoneNumber,
					CasesCount = _unitOfWork.Repository<Case>().AsQueryable().Count(c => c.LawyerId == l.Id),
					CompletedStepsCount = _unitOfWork.Repository<AiJob>().AsQueryable().Count(j => j.Case.LawyerId == l.Id && j.Status == AiJobStatus.Completed),
					WorkflowVersionsCount = _unitOfWork.Repository<WorkflowSnapshot>().AsQueryable().Count(s => s.Case.LawyerId == l.Id)
				});

			if (!string.IsNullOrWhiteSpace(search))
			{
				query = query.Where(l => l.FullName.Contains(search) || (l.PhoneNumber != null && l.PhoneNumber.Contains(search)));
			}

			query = query.OrderByDescending(l => l.CasesCount).ThenBy(l => l.FullName).ThenBy(l => l.UserId);

			var totalCount = await query.CountAsync(cancellationToken);

			List<LawyerCasesStatsDto> items;
			if (pageSize > 0)
			{
				items = await query
					.Skip((pageNumber - 1) * pageSize)
					.Take(pageSize)
					.ToListAsync(cancellationToken);
			}
			else
			{
				items = await query.ToListAsync(cancellationToken);
			}

			var result = new Lawyer.Application.Models.PaginatedList<LawyerCasesStatsDto>(
				items,
				totalCount,
				pageSize > 0 ? pageNumber : 1,
				pageSize > 0 ? pageSize : totalCount > 0 ? totalCount : 1
			);

			_logger.LogInformation("Lawyers cases stats report generated: TotalCount={TotalCount}", totalCount);

			return ApiExceptionResponse.Success(result, "Lawyers cases statistics report generated successfully");
		}
	}
}
