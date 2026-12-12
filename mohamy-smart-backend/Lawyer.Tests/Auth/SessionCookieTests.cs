using Lawyer.Controllers.Base;
using Microsoft.AspNetCore.Http;
using Microsoft.Net.Http.Headers;

namespace Lawyer.Tests.Auth;

public class SessionCookieTests
{
    private sealed class Controller : AppControllerBase
    {
        public void Issue(HttpResponse response, bool production) =>
            SetAuthCookies(response, "session-value", "refresh-value", production);
        public void Clear(HttpResponse response, bool production) =>
            ClearAuthCookies(response, production);
    }

    [Theory]
    [InlineData(true, "__Host-refresh", "/")]
    [InlineData(false, "refresh", "/api/v1/Auth/")]
    public void RefreshCookie_IssueAndClearUseMatchingPaths(bool production, string name, string path)
    {
        var controller = new Controller();
        var response = new DefaultHttpContext().Response;
        controller.Issue(response, production);
        controller.Clear(response, production);
        var cookies = SetCookieHeaderValue.ParseList(response.Headers.SetCookie.OfType<string>().ToArray())
            .Where(cookie => cookie.Name == name).ToArray();
        cookies.Should().HaveCount(2);
        cookies[0].HttpOnly.Should().BeTrue();
        cookies[1].MaxAge.Should().Be(TimeSpan.Zero);
        foreach (var cookie in cookies)
        {
            cookie.Domain.HasValue.Should().BeFalse();
            cookie.Secure.Should().Be(production);
            cookie.Path.Value.Should().Be(path);
        }
    }
}
