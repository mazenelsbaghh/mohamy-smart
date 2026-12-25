using Lawyer.Core.Dtos.Analytics;
using Lawyer.Application.IServices;
using Lawyer.Controllers.Base;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Threading.Tasks;
using System.Collections.Generic;

namespace Lawyer.Controllers
{
    [Route("api/v1/[controller]")]
    [ApiController]
    [Authorize(Roles = "Admin")]
    public class AnalyticsController : AppControllerBase
    {
        private readonly IAnalyticsService _analyticsService;

        public AnalyticsController(IAnalyticsService analyticsService)
        {
            _analyticsService = analyticsService;
        }

        [HttpGet("people")]
        [ResponseCache(NoStore = true)]
        public async Task<IActionResult> People(string metric, int page, CancellationToken ct)
        {
            if (page < 1 || page > 100000 || metric is not ("revenue" or "refunded" or "monthly" or "new" or "repeat"
                or "upgrade" or "expired" or "refund" or "today" or "active" or "quiet" or "power"))
                return BadRequest();
            return CreateResponse(await _analyticsService.GetPeopleAsync(metric, page, ct));
        }

        [HttpGet("sales")]
        [ResponseCache(NoStore = true)]
        public async Task<IActionResult> Sales(CancellationToken ct)
            => CreateResponse(await _analyticsService.GetSalesAsync(ct));

        [HttpGet("overview")]
        [ResponseCache(NoStore = true)]
        public async Task<IActionResult> Overview(CancellationToken ct)
            => CreateResponse(await _analyticsService.GetOverviewAsync(ct));

        [HttpPost("follow-up")]
        public async Task<IActionResult> ChangeFollowUp([FromBody] FollowUpChange change, CancellationToken ct)
            => CreateResponse(await _analyticsService.ChangeFollowUpAsync(change, GetUserId(), ct));

        [HttpGet("financial")]
        public async Task<IActionResult> GetFinancialMetrics()
        {
            var result = await _analyticsService.GetFinancialMetricsAsync();
            return CreateResponse(result);
        }

        [HttpGet("subscriptions")]
        public async Task<IActionResult> GetSubscriptionMetrics()
        {
            var result = await _analyticsService.GetSubscriptionMetricsAsync();
            return CreateResponse(result);
        }

        [HttpGet("engagement")]
        public async Task<IActionResult> GetEngagementMetrics()
        {
            var result = await _analyticsService.GetEngagementMetricsAsync();
            return CreateResponse(result);
        }

        [HttpGet("cohorts")]
        public async Task<IActionResult> GetCohortAnalysis()
        {
            var result = await _analyticsService.GetCohortAnalysisAsync();
            return CreateResponse(result);
        }
    }
}
