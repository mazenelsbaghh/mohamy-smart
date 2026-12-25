using System.Net;
using System.Security.Claims;
using Lawyer.API.Extensions;
using Lawyer.Application.IServices;
using Lawyer.Core.Exceptions;
using Lawyer.Hubs;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Lawyer.Tests.Auth;

public class RequestTrustTests
{
    [Theory]
    [InlineData("41.33.1.2, 172.68.10.5", "41.33.1.2")]             // visitor through Cloudflare
    [InlineData("8.8.8.8, 41.33.1.2, 172.68.10.5", "41.33.1.2")]    // visitor forging an earlier hop
    [InlineData("8.8.8.8, 41.33.1.2", "41.33.1.2")]                 // straight to the server, bypassing Cloudflare
    public async Task RateLimitsSeeTheRealVisitor(string forwardedFor, string expected)
    {
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse("172.18.0.1");
        context.Request.Headers["X-Forwarded-For"] = forwardedFor;
        var middleware = new ForwardedHeadersMiddleware(_ => Task.CompletedTask, NullLoggerFactory.Instance, Options.Create(TrustedProxies.Options()));
        await middleware.Invoke(context);
        context.Connection.RemoteIpAddress!.ToString().Should().Be(expected);
    }

    [Theory]
    [InlineData("Me", "session")]
    [InlineData("RefreshToken", "session")]
    [InlineData("AdminLogin", "auth")]
    public void OnlySignInAttempts_UseTheStrictLimit(string action, string policy)
    {
        var method = typeof(Lawyer.Controllers.AuthController).GetMethod(action)!;
        var limit = method.GetCustomAttributes(typeof(Microsoft.AspNetCore.RateLimiting.EnableRateLimitingAttribute), true)
            .Concat(typeof(Lawyer.Controllers.AuthController).GetCustomAttributes(typeof(Microsoft.AspNetCore.RateLimiting.EnableRateLimitingAttribute), true)).First();
        ((Microsoft.AspNetCore.RateLimiting.EnableRateLimitingAttribute)limit).PolicyName.Should().Be(policy);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task CaseUpdates_AreOnlyForItsLawyer(bool allowed)
    {
        var caseId = Guid.NewGuid();
        var userId = Guid.NewGuid().ToString();
        var access = new Mock<ICaseAccessValidator>();
        access.Setup(a => a.ValidateAsync(caseId, userId, false, It.IsAny<CancellationToken>()))
            .ReturnsAsync(allowed ? new Result<bool> { Data = true, Succeeded = true } : Result<bool>.Error(HttpStatusCode.Forbidden, "no"));
        var context = new Mock<HubCallerContext>();
        context.SetupGet(c => c.ConnectionId).Returns("c1");
        context.SetupGet(c => c.User).Returns(new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, userId)], "test")));
        var groups = new Mock<IGroupManager>();
        using var hub = new AiJobHub(access.Object) { Context = context.Object, Groups = groups.Object };

        var join = () => hub.JoinCase(caseId);
        if (allowed) await join.Should().NotThrowAsync();
        else await join.Should().ThrowAsync<HubException>();
        groups.Verify(g => g.AddToGroupAsync("c1", $"case-{caseId}", It.IsAny<CancellationToken>()), allowed ? Times.Once() : Times.Never());
    }
}
