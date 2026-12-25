using Lawyer.Application.Dtos.AiModelConfig;
using Lawyer.Application.IServices;
using Lawyer.Controllers.Base;
using Lawyer.Application.Services.AI;
using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace Lawyer.Controllers
{
    [Route("api/v1/[controller]")]
    [ApiController]
    [Authorize(Roles = "Admin")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public class AiModelConfigController : AppControllerBase
    {
        private readonly IAiModelConfigService _service;

        private readonly OpenAiModelCatalog _catalog;

        public AiModelConfigController(IAiModelConfigService service, OpenAiModelCatalog catalog)
        {
            _service = service;
            _catalog = catalog;
        }

        [HttpGet]
        public async Task<IActionResult> GetAllConfigs(CancellationToken cancellationToken)
        {
            var result = await _service.GetAllConfigsAsync(cancellationToken);
            return CreateResponse(result);
        }

        [HttpPut]
        public async Task<IActionResult> UpdateConfigs([FromBody] UpdateAiModelConfigRequest request, CancellationToken cancellationToken)
        {
            var adminEmail = User.FindFirst(ClaimTypes.Email)?.Value
                ?? User.FindFirst(ClaimTypes.Name)?.Value
                ?? "admin";

            var result = await _service.UpdateConfigsAsync(request, adminEmail, cancellationToken);
            return CreateResponse(result);
        }

        [HttpGet("models")]
        public async Task<IActionResult> GetAvailableModels(CancellationToken ct)
        {
            var result = _service.GetAvailableModels();
            var status = await _catalog.StatusAsync(ct);
            result.Data!.AddRange(status.Models.Select(id => new AiModelOptionDto(id, id, "OpenAI")));
            return CreateResponse(result);
        }

        [HttpGet("openai")]
        public async Task<IActionResult> OpenAiStatus(CancellationToken ct) =>
            Ok(new { data = await _catalog.StatusAsync(ct) });

        public sealed class KeyRequest
        {
            [Required, StringLength(512)]
            public string ApiKey { get; init; } = "";
        }

        [HttpPut("openai/key")]
        public async Task<IActionResult> SetOpenAiKey([FromBody] KeyRequest request, CancellationToken ct) =>
            CreateResponse(await _catalog.RefreshAsync(request.ApiKey, ct));

        [HttpPost("openai/refresh")]
        public async Task<IActionResult> RefreshOpenAiModels(CancellationToken ct) =>
            CreateResponse(await _catalog.RefreshAsync(null, ct));

        [HttpGet("stages")]
        public IActionResult GetAllStages()
        {
            var result = _service.GetAllStages();
            return CreateResponse(result);
        }
    }
}
