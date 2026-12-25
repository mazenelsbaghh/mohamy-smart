using Lawyer.Core.Dtos.Analytics;
using Lawyer.Core.Exceptions;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace Lawyer.Application.IServices
{
    public interface IAnalyticsService
    {
        Task<Result<MetricPageDto>> GetPeopleAsync(string metric, int page, CancellationToken ct);
        Task<Result<SalesDto>> GetSalesAsync(CancellationToken ct);

        Task<Result<OverviewDto>> GetOverviewAsync(CancellationToken ct);
        Task<Result<FollowUpChange>> ChangeFollowUpAsync(FollowUpChange change, Guid adminId, CancellationToken ct);
        Task<Result<FinancialMetricsDto>> GetFinancialMetricsAsync();
        Task<Result<SubscriptionLifecycleDto>> GetSubscriptionMetricsAsync();
        Task<Result<UserEngagementDto>> GetEngagementMetricsAsync();
        Task<Result<List<CohortDataDto>>> GetCohortAnalysisAsync();
    }
}
