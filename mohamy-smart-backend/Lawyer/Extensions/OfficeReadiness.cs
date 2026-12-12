using Hangfire;
using Lawyer.Core.Enum;
using Lawyer.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace Lawyer.API.Extensions;

public sealed class OfficeReadiness(AppDbContext db, JobStorage storage, IConfiguration configuration) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken)
    {
        var oldest = await db.AiJobs.AsNoTracking().Where(job => job.Status == AiJobStatus.Queued)
            .MinAsync(job => (DateTime?)job.CreatedAt, cancellationToken);
        var age = oldest.HasValue ? Math.Max(0, (DateTime.UtcNow - oldest.Value).TotalSeconds) : 0;
        var data = new Dictionary<string, object> { ["oldestQueuedSeconds"] = Math.Round(age) };
        var hasWorker = storage.GetMonitoringApi().Servers().Any(server => server.WorkersCount > 0 &&
            server.Heartbeat > DateTime.UtcNow.AddMinutes(-5));
        if (!hasWorker) return HealthCheckResult.Unhealthy("No active worker", data: data);
        var threshold = configuration.GetValue("Hangfire:MaxQueuedMinutes", 15);
        return age > TimeSpan.FromMinutes(threshold).TotalSeconds
            ? HealthCheckResult.Degraded("Workflow queue delayed", data: data)
            : HealthCheckResult.Healthy(data: data);
    }
}
