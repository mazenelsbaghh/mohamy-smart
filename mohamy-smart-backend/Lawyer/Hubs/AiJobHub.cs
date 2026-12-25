using System.Security.Claims;
using Lawyer.Application.IServices;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace Lawyer.Hubs
{
    [Authorize]
    public class AiJobHub(ICaseAccessValidator caseAccess) : Hub
    {
        public async Task JoinCase(Guid caseId)
        {
            var userId = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier) ?? string.Empty;
            var access = await caseAccess.ValidateAsync(caseId, userId, Context.User?.IsInRole("Admin") == true, Context.ConnectionAborted);
            if (!access.Succeeded)
                throw new HubException(access.Message ?? "ليس لديك صلاحية على هذه القضية");

            await Groups.AddToGroupAsync(Context.ConnectionId, $"case-{caseId}");
        }

        public async Task LeaveCase(Guid caseId)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"case-{caseId}");
        }
    }
}
