using System.Net;
using Lawyer.Application.Common;
using Lawyer.Application.IServices;
using Lawyer.Application.Services;
using Lawyer.Core.Exceptions;
using Lawyer.Tests.Helpers;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using SkiaSharp;

namespace Lawyer.Tests.Services;

public class OcrPageTests : IDisposable
{
    private const string Blank = """{"responses":[{}]}""";
    private const string Client = "نص سري من مستند الموكل";
    private readonly AiTestOffice _office = new();
    private readonly LogLines<CaseOcrService> _log = new();

    public void Dispose() => _office.Dispose();

    private static string Page(string text) => """{"responses":[{"fullTextAnnotation":{"text":"@"}}]}""".Replace("@", text);

    private Task<Result<List<string>>> ReadAsync(StubHttp http, List<IFormFile> files, CancellationToken ct = default, params (string, string)[] settings)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(settings.Select(x => KeyValuePair.Create<string, string?>(x.Item1, x.Item2))
            .Append(new("GoogleVision:ApiKey", "test"))).Build();
        var db = _office.Open();
        return new CaseOcrService(_log, _office.Providers.Object, http, config, AiTestOffice.Unit(db), Mock.Of<IAiUsageTrackingService>(),
            new AiPointAccountingService(db), new PromptTemplateCache("/none")).ExtractTextFromImagesAsync(files, _office.UserId.ToString(), ct);
    }

    private static IFormFile File(byte[] bytes, string type = "image/png", long? length = null) =>
        new FormFile(new MemoryStream(bytes), 0, length ?? bytes.Length, "images", "اسم الموكل.png") { Headers = new HeaderDictionary(), ContentType = type };

    private static IFormFile Pdf(int pages)
    {
        using var stream = new MemoryStream();
        using (var document = SKDocument.CreatePdf(stream))
        {
            for (var i = 0; i < pages; i++) { document.BeginPage(100, 100); document.EndPage(); }
            document.Close();
        }
        return File(stream.ToArray(), "application/pdf");
    }

    [Fact]
    public async Task A_blank_page_keeps_its_place_and_the_rest_is_delivered_for_one_point()
    {
        var http = new StubHttp(Page("الأولى"), Blank, Page("الثالثة"));

        var result = await ReadAsync(http, [Pdf(3)]);

        result.Data.Should().Equal("الأولى", "", "الثالثة");
        http.Bodies.Should().HaveCount(3);
        await _office.ShouldHaveUsedAsync(1, charges: 1);
    }

    [Fact]
    public async Task All_blank_pages_fail_without_a_charge()
    {
        var result = await ReadAsync(new StubHttp(Blank), [File([1]), File([2])]);

        result.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    [Fact]
    public async Task Cancelling_stops_the_remaining_pages_without_a_charge()
    {
        using var stop = new CancellationTokenSource();
        var http = new StubHttp(Page("نص")) { OnCall = stop.Cancel };

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => ReadAsync(http, [Pdf(3)], stop.Token));

        http.Bodies.Should().HaveCount(1);
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    [Fact]
    public async Task Limits_have_safe_defaults_name_the_number_and_apply_before_any_reading()
    {
        var http = new StubHttp(Page("نص"));

        (await ReadAsync(http, [Pdf(60), Pdf(41)])).Message.Should().Contain("100");
        (await ReadAsync(http, Enumerable.Repeat(File([1]), 51).ToList())).Message.Should().Contain("50");
        (await ReadAsync(http, [File([1], length: 50L * 1024 * 1024 + 1)])).Message.Should().Contain("50");
        (await ReadAsync(http, [Pdf(3)], default, ("Ocr:MaxPages", "2"))).Message.Should().Contain("2");

        http.Bodies.Should().BeEmpty();
        await _office.ShouldHaveUsedAsync(0, charges: 0);
    }

    [Fact]
    public async Task Logs_hold_no_client_text_or_file_names()
    {
        await ReadAsync(new StubHttp(Page(Client)), [File([1])]);
        await ReadAsync(new StubHttp("not json " + Client), [File([1])]);
        await ReadAsync(new StubHttp(Page(Client)), [File([1], "application/pdf")]);

        _log.Lines.Should().NotBeEmpty();
        string.Join("\n", _log.Lines).Should().NotContain(Client).And.NotContain("اسم الموكل");
    }
}
