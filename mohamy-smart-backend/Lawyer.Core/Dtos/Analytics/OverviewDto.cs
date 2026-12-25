namespace Lawyer.Core.Dtos.Analytics;

public record FollowUpChange(Guid SourceId, string Reason, int Revision, bool Done);
public record FollowUpEventDto(DateTimeOffset ChangedAt, string Admin, bool Done);
public record FollowUpDto(Guid SourceId, Guid UserId, string Name, string Reason, string Detail,
    DateTimeOffset At, int Revision, List<FollowUpEventDto> History);
public record DailyTotalsDto(DateOnly Day, decimal Collected, int FirstCases, int FirstPayments, int ReviewPayments);
public record OverviewDto(DateTimeOffset AsOf, List<FollowUpDto> FollowUps, List<DailyTotalsDto> Days);
public record MetricPersonDto(Guid UserId, string Name, decimal Value);
public record MetricPageDto(List<MetricPersonDto> Items, int Total, int Page, decimal Sum);

public record PlanSalesDto(int Id, string Name, string Product, int Buyers, decimal Revenue, long Points);
public record StalledDto(string Workflow, int Step, int Cases);
public record SalesDto(DateOnly From, DateOnly Today, int RegisteredToday, int FirstDocumentToday,
    int FirstDraftToday, int BuyersToday, int OfficeOnly, int Registered, int Converted,
    int TrialUsers, int PaidTrials, decimal AiCostUsd, List<PlanSalesDto> Plans, StalledDto? Stalled);
