using Lawyer.Core.Dtos.Analytics;
using Lawyer.Application.IServices;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Exceptions;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace Lawyer.Application.Services
{
    public class AnalyticsService : IAnalyticsService
    {
        private readonly IAnalyticsRepository _analyticsRepository;

        public AnalyticsService(IAnalyticsRepository analyticsRepository)
        {
            _analyticsRepository = analyticsRepository;
        }

        public async Task<Result<MetricPageDto>> GetPeopleAsync(string metric, int page, CancellationToken ct)
            => Result<MetricPageDto>.Success(await _analyticsRepository.GetPeopleAsync(metric, page, ct));

        public async Task<Result<SalesDto>> GetSalesAsync(CancellationToken ct)
            => Result<SalesDto>.Success(await _analyticsRepository.GetSalesAsync(ct));

        public async Task<Result<OverviewDto>> GetOverviewAsync(CancellationToken ct)
            => Result<OverviewDto>.Success(await _analyticsRepository.GetOverviewAsync(ct));

        public async Task<Result<FollowUpChange>> ChangeFollowUpAsync(FollowUpChange change, Guid adminId, CancellationToken ct)
        {
            if (!await _analyticsRepository.ChangeFollowUpAsync(change, adminId, ct))
                return Result<FollowUpChange>.Error(System.Net.HttpStatusCode.Conflict, "تغيرت الحالة. حدّث القائمة قبل المحاولة.");
            return Result<FollowUpChange>.Success(change);
        }

        public async Task<Result<FinancialMetricsDto>> GetFinancialMetricsAsync()
        {
            var data = await _analyticsRepository.GetFinancialMetricsAsync();
            return Result<FinancialMetricsDto>.Success(data);
        }

        public async Task<Result<SubscriptionLifecycleDto>> GetSubscriptionMetricsAsync()
        {
            var data = await _analyticsRepository.GetSubscriptionMetricsAsync();
            return Result<SubscriptionLifecycleDto>.Success(data);
        }

        public async Task<Result<UserEngagementDto>> GetEngagementMetricsAsync()
        {
            var data = await _analyticsRepository.GetEngagementMetricsAsync();
            return Result<UserEngagementDto>.Success(data);
        }

        public async Task<Result<List<CohortDataDto>>> GetCohortAnalysisAsync()
        {
            var data = await _analyticsRepository.GetCohortAnalysisAsync();
            return Result<List<CohortDataDto>>.Success(data);
        }
    }
}
