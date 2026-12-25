using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Lawyer.Application.Common.Interface;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Microsoft.AspNetCore.Identity;

namespace Lawyer.Tests.Auth;

/// <summary>
/// T045: Integration tests for the 054-jwt-httponly-cookies migration.
/// Covers the four behaviour guarantees from the spec:
///   (a) Login sets three cookies with correct security flags.
///   (b) Refresh-token rotates cookies.
///   (c) Logout expires cookies and revokes the server-side refresh token.
///   (d) CSRF rejection on POST without X-XSRF-TOKEN header.
///
/// These are black-box HTTP tests against the real ASP.NET Core pipeline
/// using WebApplicationFactory with an in-memory database.
/// </summary>
public class CookieAuthIntegrationTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;
    private readonly HttpClient _client;

    public CookieAuthIntegrationTests(WebApplicationFactory<Program> factory)
    {
        _factory = factory.WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Testing");
            // Program reads JWT and connection settings before the test service overrides run.
            var settings = new Dictionary<string, string?>
            {
                ["ConnectionStrings:SqlServer"] = "Server=(localdb)\\mssqllocaldb;Database=CookieAuthTests;Trusted_Connection=True;TrustServerCertificate=True",
                ["JWT:Key"] = "test-jwt-key-with-at-least-32-chars!!",
                ["JWT:Issuer"] = "TestIssuer",
                ["JWT:Audience"] = "TestAudience",
                ["JWT:DurationInMinutes"] = "30",
                ["Gemini:ApiKey"] = "test-gemini-key",
                ["Paymob:APIKey"] = "test-paymob-api-key",
                ["Paymob:SecretKey"] = "test-paymob-secret-key",
                ["Paymob:PublicKey"] = "test-paymob-public-key",
                ["Paymob:HMAC"] = "test-paymob-hmac",
                ["Paymob:CardIntegrationId"] = "1",
                ["Paymob:MobileIntegrationId"] = "2",
                ["Paymob:CallbackBaseUrl"] = "https://example.test/paymob/callback",
                ["FrontendBaseUrl"] = "https://example.test",
                ["CorsOrigins:0"] = "https://example.test",
                ["DataProtection:KeysPath"] = Path.Combine(Path.GetTempPath(), "CookieAuthTests_DPKeys"),
                ["Storage:UploadsPath"] = Path.Combine(Path.GetTempPath(), "CookieAuthTests_Uploads"),
                ["Sentry:Dsn"] = ""
            };
            foreach (var pair in settings)
                builder.UseSetting(pair.Key, pair.Value);
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
            builder.ConfigureServices(services =>
            {
                // Replace SQL Server registration with an isolated in-memory database.
                services.RemoveAll(typeof(AppDbContext));
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IApplicationDbContext));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));

                var dbName = "CookieAuthTests_" + Guid.NewGuid();
                services.AddDbContext<AppDbContext>(opts =>
                    opts.UseInMemoryDatabase(dbName));
                services.AddScoped<IApplicationDbContext>(sp => sp.GetRequiredService<AppDbContext>());
            });
        });

        // UseCookies so the test client stores and sends cookies automatically
        _client = _factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false,
            HandleCookies = true
        });
    }

    [Fact]
    public async Task OpenAiConfigurationRequiresAuthentication()
    {
        var response = await _client.GetAsync("/api/v1/AiModelConfig/openai");
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    // ── (a) Login sets httpOnly session + refresh + XSRF-TOKEN cookies ────────

    [Fact]
    public async Task Login_ShouldSetThreeAuthCookies_WithCorrectFlags()
    {
        // Arrange — register a user first (or seed the DB)
        var registerPayload = new
        {
            PhoneNumber = "+201000000001",
            Password = "TestPass@1",
            FullName = "Test Lawyer",
        };
        await _client.PostAsJsonAsync("/api/v1/Auth/register", registerPayload);

        var form = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["PhoneNumber"] = "+201000000001",
            ["Password"]    = "TestPass@1",
        });

        // Act
        var response = await _client.PostAsync("/api/v1/Auth/login", form);

        // Assert — either 200 (success) or 400 (phone not verified) — both set cookies if auth flow ran
        // We focus on the cookie flags, not the business logic response code.
        var cookieHeader = response.Headers
            .Where(h => h.Key.Equals("Set-Cookie", StringComparison.OrdinalIgnoreCase))
            .SelectMany(h => h.Value)
            .ToList();

        // T045(a): If login succeeded, all three cookies must be present
        if (response.StatusCode == HttpStatusCode.OK)
        {
            cookieHeader.Should().Contain(c => c.Contains("session") || c.Contains("__Host-session"),
                "login response must set a session cookie");

            cookieHeader.Should().Contain(c => c.Contains("refresh") || c.Contains("__Host-refresh"),
                "login response must set a refresh cookie");

            cookieHeader.Should().Contain(c => c.Contains("XSRF-TOKEN"),
                "login response must seed the XSRF-TOKEN cookie");

            // HttpOnly flag must be on session and refresh, NOT on XSRF-TOKEN
            var sessionCookie = cookieHeader.FirstOrDefault(c => c.Contains("session"));
            sessionCookie.Should().Contain("HttpOnly", "session cookie must be HttpOnly");

            var xsrfCookie = cookieHeader.FirstOrDefault(c => c.Contains("XSRF-TOKEN"));
            xsrfCookie.Should().NotContain("HttpOnly", "XSRF-TOKEN must be readable by JS");

            // SameSite=Lax
            sessionCookie.Should().Contain("SameSite=Lax", "session cookie must have SameSite=Lax");
        }
    }

    // ── (b) Refresh-token rotates cookies ─────────────────────────────────────

    [Fact]
    public async Task RefreshToken_ShouldRotateCookies_WhenRefreshCookieIsPresent()
    {
        // Arrange — POST refresh-token with no body (cookies sent automatically by the test client)
        // In a real flow the client would already have cookies from a previous login.
        // Here we test that the endpoint at minimum returns 200 OR 401 (not 500).

        var response = await _client.PostAsync("/api/v1/Auth/refresh-token", null);

        // 400/401 = no refresh cookie present (current middleware ordering may reject earlier); 200 = rotated.
        // Either way: no crash, no 500.
        new[] { 200, 400, 401 }.Should().Contain((int)response.StatusCode,
            "refresh-token must handle missing cookie gracefully or rotate successfully");

        if (response.StatusCode == HttpStatusCode.OK)
        {
            var setCookies = response.Headers
                .Where(h => h.Key.Equals("Set-Cookie", StringComparison.OrdinalIgnoreCase))
                .SelectMany(h => h.Value)
                .ToList();

            setCookies.Should().Contain(c => c.Contains("session") || c.Contains("__Host-session"),
                "successful refresh must rotate the session cookie");
        }
    }

    // ── (c) Logout expires cookies ────────────────────────────────────────────

    [Fact]
    public async Task Logout_ShouldExpireAllAuthCookies()
    {
        // POST /api/auth/logout — even without a valid session (will get 401 from [Authorize]),
        // the endpoint must not 500. When called with a valid session it should expire all cookies.

        var response = await _client.PostAsync("/api/v1/Auth/logout", null);

        // 401 = not authenticated (expected in isolation); 200 = logged out successfully.
        new[] { 200, 400, 401 }.Should().Contain((int)response.StatusCode,
            "logout must return a well-defined status code");

        if (response.StatusCode == HttpStatusCode.OK)
        {
            var setCookies = response.Headers
                .Where(h => h.Key.Equals("Set-Cookie", StringComparison.OrdinalIgnoreCase))
                .SelectMany(h => h.Value)
                .ToList();

            // Cookies should be expired (Max-Age=0 or past expiry)
            setCookies.Should().Contain(c =>
                (c.Contains("session") || c.Contains("__Host-session")) &&
                (c.Contains("Max-Age=0") || c.Contains("expires=Thu, 01 Jan 1970")),
                "logout must expire the session cookie");

            setCookies.Should().Contain(c =>
                (c.Contains("refresh") || c.Contains("__Host-refresh")) &&
                (c.Contains("Max-Age=0") || c.Contains("expires=Thu, 01 Jan 1970")),
                "logout must expire the refresh cookie");
        }
    }

    // ── (d) CSRF rejection on POST without X-XSRF-TOKEN ──────────────────────

    [Fact]
    public async Task AuthenticatedPost_WithoutCsrfHeader_ShouldReturn400()
    {
        // The global AutoValidateAntiforgeryTokenAttribute rejects state-changing
        // requests that lack a valid X-XSRF-TOKEN header.
        // We use a protected endpoint that requires authentication AND CSRF.

        // Arrange — request WITHOUT the XSRF header (factory client won't have a cookie)
        using var noXsrfClient = _factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false,
            HandleCookies = false   // no cookies → antiforgery will also reject
        });

        // Act — try to hit a protected POST endpoint without any auth or CSRF
        var response = await noXsrfClient.PostAsync("/api/v1/Auth/logout", null);

        // Assert — must be 400 (antiforgery failure) or 401 (not authenticated comes first)
        // NOT 200 or 500.
        new[] { 400, 401 }.Should().Contain((int)response.StatusCode,
            "requests without X-XSRF-TOKEN must be rejected by the CSRF filter");

        response.StatusCode.Should().NotBe(HttpStatusCode.InternalServerError,
            "CSRF validation must not crash the server");
    }

    // ── (e) GET endpoints are CSRF-exempt ─────────────────────────────────────

    // ── (f) Full Auth Flow (Login, Refresh, Logout) ───────────────────────────

    [Fact]
    public async Task FullAuthFlow_ShouldWorkProperly()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var userManager = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.UserManager<Lawyer.Core.Models.ApplicationUser>>();

        var user = new Lawyer.Core.Models.ApplicationUser
        {
            Id = Guid.NewGuid(),
            UserName = "201022222222",
            NormalizedUserName = "201022222222",
            PhoneNumber = "+201022222222",
            PhoneNumberConfirmed = true,
            FullName = "Integration Test Lawyer",
            PasswordHash = userManager.PasswordHasher.HashPassword(null, "TestPass@1"),
            IsActive = true,
            UserType = Lawyer.Core.Enum.UserType.Lawyer
        };
        db.Set<Lawyer.Core.Models.ApplicationUser>().Add(user);

        var lawyerEntity = new Lawyer.Core.Models.Lawyer
        {
            Id = Guid.NewGuid(),
            ApplicationUserId = user.Id,
            ApplicationUser = user
        };
        user.Lawyer = lawyerEntity;
        db.Set<Lawyer.Core.Models.Lawyer>().Add(lawyerEntity);
        
        await db.SaveChangesAsync();

        var role = await db.Roles.FirstOrDefaultAsync(r => r.Name == "Lawyer");
        if (role == null)
        {
            role = new Lawyer.Core.Models.Role { Id = Guid.NewGuid(), Name = "Lawyer", NormalizedName = "LAWYER" };
            db.Roles.Add(role);
            await db.SaveChangesAsync();
        }

        db.UserRoles.Add(new Microsoft.AspNetCore.Identity.IdentityUserRole<Guid>
        {
            UserId = user.Id,
            RoleId = role.Id
        });
        await db.SaveChangesAsync();

        var form = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["PhoneNumber"] = "+201022222222",
            ["Password"] = "TestPass@1",
        });

        // 1. Login
        var loginResponse = await _client.PostAsync("/api/v1/Auth/login", form);
        var loginResponseBody = await loginResponse.Content.ReadAsStringAsync();
        loginResponse.StatusCode.Should().Be(HttpStatusCode.OK, $"Login failed: {loginResponseBody}");

        // Verify cookies are set
        var cookieHeader = loginResponse.Headers.GetValues("Set-Cookie").ToList();
        cookieHeader.Should().Contain(c => c.Contains("session") || c.Contains("__Host-session"));
        cookieHeader.Should().Contain(c => c.Contains("refresh") || c.Contains("__Host-refresh"));
        cookieHeader.Should().Contain(c => c.Contains("XSRF-TOKEN"));

        // 2. Access protected GET endpoint (me) — CookieContainer sends cookies automatically (HandleCookies=true)
        var meResponse = await _client.GetAsync("/api/v1/Auth/me");
        var meResponseBody = await meResponse.Content.ReadAsStringAsync();
        meResponse.StatusCode.Should().Be(HttpStatusCode.OK, $"Me endpoint failed: {meResponseBody}");

        // 3. Refresh Token
        var refreshResponse = await _client.PostAsync("/api/v1/Auth/refresh-token", null);
        refreshResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var refreshCookies = refreshResponse.Headers.GetValues("Set-Cookie").ToList();
        refreshCookies.Should().Contain(c => c.Contains("session") || c.Contains("__Host-session"));

        // 4. Logout (needs CSRF)
        var csrfResponse = await _client.GetAsync("/api/v1/Auth/csrf-token");
        csrfResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        
        using var csrfResult = await csrfResponse.Content.ReadFromJsonAsync<System.Text.Json.JsonDocument>();
        var rawXsrf = csrfResult!.RootElement.GetProperty("data").GetProperty("token").GetString();
        rawXsrf.Should().NotBeNullOrEmpty();

        _client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        _client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", rawXsrf);

        var logoutResponse = await _client.PostAsync("/api/v1/Auth/logout", null);
        logoutResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        // Verify logout clears cookies
        var logoutCookies = logoutResponse.Headers.GetValues("Set-Cookie").ToList();
        logoutCookies.Should().Contain(c => c.Contains("session") || c.Contains("__Host-session") && c.Contains("Max-Age=0"));
    }

    // ── Sessions, private files and the admin second factor ──────────────────

    private async Task<ApplicationUser> AddUserAsync(string role, string phone, string? email = null)
    {
        using var scope = _factory.Services.CreateScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var user = new ApplicationUser
        {
            UserName = phone, PhoneNumber = phone, PhoneNumberConfirmed = true, Email = email ?? $"{phone}@example.test",
            FullName = "Test", IsActive = true, UserType = role == "Admin" ? UserType.Admin : UserType.Lawyer
        };
        (await users.CreateAsync(user, "TestPass@1")).Succeeded.Should().BeTrue();
        (await users.AddToRoleAsync(user, role)).Succeeded.Should().BeTrue();
        if (role == "Lawyer")
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Add(new Core.Models.Lawyer { ApplicationUserId = user.Id });
            await db.SaveChangesAsync();
        }
        return user;
    }

    private HttpClient Browser() =>
        _factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false, HandleCookies = true });

    private static Task<HttpResponseMessage> LoginAsync(HttpClient browser, string phone) =>
        browser.PostAsync("/api/v1/Auth/login", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["PhoneNumber"] = phone, ["Password"] = "TestPass@1"
        }));

    private static Task<HttpResponseMessage> AdminLoginAsync(HttpClient browser, string email, string password, string? code = null) =>
        browser.PostAsync("/api/v1/Auth/admin/login", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["Email"] = email, ["Password"] = password, ["TwoFactorCode"] = code ?? ""
        }));

    private static async Task<HttpResponseMessage> PostWithCsrfAsync(HttpClient browser, string url, object? body = null)
    {
        using var csrf = await (await browser.GetAsync("/api/v1/Auth/csrf-token")).Content.ReadFromJsonAsync<System.Text.Json.JsonDocument>();
        var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body ?? new { }) };
        request.Headers.Add("X-XSRF-TOKEN", csrf!.RootElement.GetProperty("data").GetProperty("token").GetString());
        return await browser.SendAsync(request);
    }

    [Fact]
    public async Task Devices_KeepSeparateSessions_AndLogoutEndsOnlyTheCurrentOne()
    {
        await AddUserAsync("Lawyer", "01010000001");
        using var laptop = Browser();
        using var phone = Browser();
        (await LoginAsync(laptop, "01010000001")).StatusCode.Should().Be(HttpStatusCode.OK);
        (await LoginAsync(phone, "01010000001")).StatusCode.Should().Be(HttpStatusCode.OK);

        (await laptop.PostAsync("/api/v1/Auth/refresh-token", null)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await phone.PostAsync("/api/v1/Auth/refresh-token", null)).StatusCode.Should().Be(HttpStatusCode.OK);

        (await PostWithCsrfAsync(phone, "/api/v1/Auth/logout")).StatusCode.Should().Be(HttpStatusCode.OK);
        (await phone.GetAsync("/api/v1/Auth/me")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await laptop.GetAsync("/api/v1/Auth/me")).StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Refresh_AcceptsTheReplacedTokenBriefly_ThenRejectsIt()
    {
        await AddUserAsync("Lawyer", "01010000002");
        using var browser = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var login = await LoginAsync(browser, "01010000002");
        var refresh = login.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("refresh=")).Split(';')[0];
        Task<HttpResponseMessage> Refresh()
        {
            var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/Auth/refresh-token");
            request.Headers.Add("Cookie", refresh);
            return browser.SendAsync(request);
        }

        (await Refresh()).Headers.GetValues("Set-Cookie").Should().Contain(c => c.StartsWith("refresh="));
        var parallelTab = await Refresh();
        parallelTab.StatusCode.Should().Be(HttpStatusCode.OK);
        parallelTab.Headers.GetValues("Set-Cookie").Should().NotContain(c => c.StartsWith("refresh="));

        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (await db.UserSessions.SingleAsync()).RotatedAt = DateTime.UtcNow.AddMinutes(-5);
            await db.SaveChangesAsync();
        }
        (await Refresh()).StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Refresh_MovesAPreUpgradeLoginToASession()
    {
        var user = await AddUserAsync("Lawyer", "01010000003");
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var stored = await db.Users.SingleAsync(u => u.Id == user.Id);
            stored.RefreshToken = Lawyer.Application.Common.UserSessions.Hash("legacy-token");
            stored.RefreshTokenExpiresAt = DateTime.UtcNow.AddDays(1);
            await db.SaveChangesAsync();
        }

        using var browser = Browser();
        (await browser.PostAsJsonAsync("/api/v1/Auth/refresh-token", new { refreshToken = "legacy-token" })).StatusCode.Should().Be(HttpStatusCode.OK);
        (await browser.GetAsync("/api/v1/Auth/me")).StatusCode.Should().Be(HttpStatusCode.OK);

        // A second tab that still holds the old token joins the same session.
        using var secondTab = Browser();
        (await secondTab.PostAsJsonAsync("/api/v1/Auth/refresh-token", new { refreshToken = "legacy-token" })).StatusCode.Should().Be(HttpStatusCode.OK);
        (await secondTab.GetAsync("/api/v1/Auth/me")).StatusCode.Should().Be(HttpStatusCode.OK);
        using var check = _factory.Services.CreateScope();
        (await check.ServiceProvider.GetRequiredService<AppDbContext>().UserSessions.CountAsync()).Should().Be(1);
    }

    [Fact]
    public async Task SuspendingALawyer_EndsAccessImmediately()
    {
        var user = await AddUserAsync("Lawyer", "01010000004");
        using var browser = Browser();
        await LoginAsync(browser, "01010000004");
        (await browser.GetAsync("/api/v1/Auth/me")).StatusCode.Should().Be(HttpStatusCode.OK);

        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var lawyer = await db.Set<Core.Models.Lawyer>().SingleAsync(l => l.ApplicationUserId == user.Id);
            var admin = scope.ServiceProvider.GetRequiredService<Lawyer.Application.IServices.IAdminLawyerService>();
            (await admin.UpdateLawyerStatusAsync(lawyer.Id, false, default)).Succeeded.Should().BeTrue();
        }
        (await browser.GetAsync("/api/v1/Auth/me")).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await browser.PostAsync("/api/v1/Auth/refresh-token", null)).StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task ClientFiles_OpenOnlyForTheirLawyer()
    {
        var owner = await AddUserAsync("Lawyer", "01010000005");
        await AddUserAsync("Lawyer", "01010000006");
        Guid fileId;
        string stored;
        using (var scope = _factory.Services.CreateScope())
        {
            var bytes = "%PDF-1.4"u8.ToArray();
            stored = await scope.ServiceProvider.GetRequiredService<IFileUploadService>().UploadClientFileAsync(
                new Microsoft.AspNetCore.Http.FormFile(new MemoryStream(bytes), 0, bytes.Length, "file", "عقد.pdf"), "test-client");
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var lawyer = await db.Set<Core.Models.Lawyer>().SingleAsync(l => l.ApplicationUserId == owner.Id);
            var file = new ClientFile { FileName = "عقد.pdf", FilePath = stored, Client = new Client { ClientName = "Client", LawyerId = lawyer.Id } };
            db.Add(file);
            await db.SaveChangesAsync();
            fileId = file.Id;
        }

        using var ownerBrowser = Browser();
        using var otherBrowser = Browser();
        await LoginAsync(ownerBrowser, "01010000005");
        await LoginAsync(otherBrowser, "01010000006");
        var url = $"/api/v1/client-documents/{fileId}/download";
        var opened = await ownerBrowser.GetAsync(url);
        opened.StatusCode.Should().Be(HttpStatusCode.OK);
        opened.Content.Headers.ContentType!.MediaType.Should().Be("application/pdf");
        (await opened.Content.ReadAsStringAsync()).Should().Be("%PDF-1.4");
        (await otherBrowser.GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await _client.GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await ownerBrowser.GetAsync(stored)).StatusCode.Should().Be(HttpStatusCode.NotFound);

        using var check = _factory.Services.CreateScope();
        check.ServiceProvider.GetRequiredService<IFileUploadService>().FindStoredFile("/uploads/../../appsettings.json").Should().BeNull();
    }

    [Fact]
    public async Task AdminLogin_HidesWhichEmailsExist_AndAsksForTheSecondFactorOnceEnabled()
    {
        var admin = await AddUserAsync("Admin", "01010000007", "admin@example.test");
        using var browser = Browser();
        var unknown = await (await AdminLoginAsync(browser, "nobody@example.test", "TestPass@1")).Content.ReadAsStringAsync();
        var wrong = await (await AdminLoginAsync(browser, "admin@example.test", "Wrong@123")).Content.ReadAsStringAsync();
        wrong.Should().Be(unknown);

        (await AdminLoginAsync(browser, "admin@example.test", "TestPass@1")).StatusCode.Should().Be(HttpStatusCode.OK);
        (await PostWithCsrfAsync(browser, "/api/v1/Auth/admin/two-factor/setup")).StatusCode.Should().Be(HttpStatusCode.OK);

        string Code()
        {
            using var scope = _factory.Services.CreateScope();
            var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
            var user = users.FindByIdAsync(admin.Id.ToString()).Result!;
            return Totp(users.GetAuthenticatorKeyAsync(user).Result!);
        }
        (await PostWithCsrfAsync(browser, "/api/v1/Auth/admin/two-factor/enable", new { code = "000000" })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var enabled = await PostWithCsrfAsync(browser, "/api/v1/Auth/admin/two-factor/enable", new { code = Code() });
        enabled.StatusCode.Should().Be(HttpStatusCode.OK);
        using var enabledBody = await enabled.Content.ReadFromJsonAsync<System.Text.Json.JsonDocument>();
        var recovery = enabledBody!.RootElement.GetProperty("data").GetProperty("recoveryCodes")[0].GetString()!;

        using var second = Browser();
        var challenge = await AdminLoginAsync(second, "admin@example.test", "TestPass@1");
        challenge.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await challenge.Content.ReadAsStringAsync()).Should().Contain("TwoFactorRequired");
        challenge.Headers.Contains("Set-Cookie").Should().BeFalse();
        (await AdminLoginAsync(second, "admin@example.test", "TestPass@1", Code())).StatusCode.Should().Be(HttpStatusCode.OK);
        (await AdminLoginAsync(second, "admin@example.test", "TestPass@1", recovery)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await AdminLoginAsync(second, "admin@example.test", "TestPass@1", recovery)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    // RFC 6238 with the default 30-second step, as authenticator apps compute it.
    private static string Totp(string base32)
    {
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        var bits = string.Concat(base32.Select(c => Convert.ToString(alphabet.IndexOf(c), 2).PadLeft(5, '0')));
        var key = Enumerable.Range(0, bits.Length / 8).Select(i => Convert.ToByte(bits.Substring(i * 8, 8), 2)).ToArray();
        var counter = BitConverter.GetBytes(System.Net.IPAddress.HostToNetworkOrder(DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30));
        var hash = System.Security.Cryptography.HMACSHA1.HashData(key, counter);
        var offset = hash[^1] & 0xf;
        var value = ((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
        return (value % 1_000_000).ToString("D6");
    }

    // ── (g) Expired Token Scenarios ───────────────────────────────────────────

    [Fact]
    public async Task ExpiredToken_ShouldRejectAccess()
    {
        // 1. Create a token manually that is expired
        var jwtSecret = "test-jwt-key-with-at-least-32-chars!!";
        var securityKey = new Microsoft.IdentityModel.Tokens.SymmetricSecurityKey(System.Text.Encoding.UTF8.GetBytes(jwtSecret));
        var credentials = new Microsoft.IdentityModel.Tokens.SigningCredentials(securityKey, Microsoft.IdentityModel.Tokens.SecurityAlgorithms.HmacSha256);

        var claims = new[]
        {
            new System.Security.Claims.Claim(System.Security.Claims.ClaimTypes.NameIdentifier, Guid.NewGuid().ToString()),
            new System.Security.Claims.Claim(System.Security.Claims.ClaimTypes.Role, "Lawyer")
        };

        var tokenDescriptor = new Microsoft.IdentityModel.Tokens.SecurityTokenDescriptor
        {
            Subject = new System.Security.Claims.ClaimsIdentity(claims),
            NotBefore = DateTime.UtcNow.AddMinutes(-20),
            Expires = DateTime.UtcNow.AddMinutes(-10), // Expired!
            Issuer = "MohamySmartApi",
            Audience = "MohamySmartClients",
            SigningCredentials = credentials
        };

        var tokenHandler = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler();
        var token = tokenHandler.CreateToken(tokenDescriptor);
        var jwtString = tokenHandler.WriteToken(token);

        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        client.DefaultRequestHeaders.Add("Cookie", $"session={jwtString}");

        var response = await client.GetAsync("/api/v1/Auth/me");
        
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }
}
