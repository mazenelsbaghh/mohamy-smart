using Lawyer.Core.Dtos.Analytics;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace Lawyer.Core.IRepositories
{
    public interface IAnalyticsRepository
    {
        Task<MetricPageDto> GetPeopleAsync(string metric, int page, CancellationToken ct);
        Task<SalesDto> GetSalesAsync(CancellationToken ct);

        Task<OverviewDto> GetOverviewAsync(CancellationToken ct);
        Task<bool> ChangeFollowUpAsync(FollowUpChange change, Guid adminId, CancellationToken ct);
        Task<FinancialMetricsDto> GetFinancialMetricsAsync();
        Task<SubscriptionLifecycleDto> GetSubscriptionMetricsAsync();
        Task<UserEngagementDto> GetEngagementMetricsAsync();
        Task<List<CohortDataDto>> GetCohortAnalysisAsync();
    }
}
