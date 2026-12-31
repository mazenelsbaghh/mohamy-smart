using System.Net;
using FluentAssertions;
using Lawyer.API.Middlewares;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;

namespace Lawyer.Tests;

public sealed class PublicFilesTests : IDisposable
{
    private readonly string root = Directory.CreateTempSubdirectory("public-files").FullName;

    public PublicFilesTests()
    {
        foreach (var file in new[] { "prompts/step.txt", "prompts/المرحلة/خطوة.txt", "uploads/id.txt", "Fonts/font.txt", "logo.txt" })
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.Combine(root, file))!);
            File.WriteAllText(Path.Combine(root, file), "content");
        }
    }

    public void Dispose() => Directory.Delete(root, true);

    [Theory]
    [InlineData("/prompts/step.txt", 404)]
    [InlineData("//prompts/step.txt", 404)]
    [InlineData("/PROMPTS/step.txt", 404)]
    [InlineData("/%70rompts/step.txt", 404)]
    [InlineData("/Fonts/..//prompts/step.txt", 404)]
    [InlineData("/Fonts/%2e%2e/prompts/step.txt", 404)]
    [InlineData("/prompts/%D8%A7%D9%84%D9%85%D8%B1%D8%AD%D9%84%D8%A9/%D8%AE%D8%B7%D9%88%D8%A9.txt", 404)]
    [InlineData("//uploads/id.txt", 404)]
    [InlineData("/Fonts/font.txt", 200)]
    [InlineData("/logo.txt", 200)]
    public async Task Prompts_and_client_files_are_not_served(string path, int status)
    {
        using var host = await new HostBuilder().ConfigureWebHost(web => web.UseTestServer().UseWebRoot(root)
            .ConfigureServices(s => s.AddRouting())
            .Configure(app => { app.UseRouting(); app.UsePublicFiles(); })).StartAsync();
        var response = await host.GetTestServer().SendAsync(c =>
        {
            c.Request.Method = "GET";
            c.Request.Path = Uri.UnescapeDataString(path);
        });
        ((HttpStatusCode)response.Response.StatusCode).Should().Be((HttpStatusCode)status);
    }
}
