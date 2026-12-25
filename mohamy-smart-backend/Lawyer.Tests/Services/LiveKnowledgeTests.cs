using Lawyer.Application.IServices.AI;
using Lawyer.API.Extensions;
using Lawyer.Application.Common;
using Lawyer.Application.IServices;
using Lawyer.Application.Services.AI;
using Lawyer.Application.Services.Knowledge;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Enum;
using Lawyer.Infrastructure.Persistence;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using System.Text.Json;
using Xunit;

namespace Lawyer.Tests.Services;

// Explicit opt-in only. No site, SMTP, SQL Server, real user or subscription is involved.
public class LiveKnowledgeTests
{
    private sealed class ClientFactory : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new();
    }

    private sealed class PaidFactAttribute : FactAttribute
    {
        public PaidFactAttribute()
        {
            if (Environment.GetEnvironmentVariable("LEGAL_PAID_FIXTURES") != "fiction-only")
                Skip = "Opt-in real provider test";
        }
    }

    private sealed class ReplayAttribute : FactAttribute
    {
        public ReplayAttribute()
        {
            if (Environment.GetEnvironmentVariable("LEGAL_REPLAY") == null)
                Skip = "Requires saved fictional examples";
        }
    }

    [Replay]
    public void ReplaySavedResponsesThroughStepSchemas()
    {
        var path = Environment.GetEnvironmentVariable("LEGAL_REPLAY")!;
        var files = Directory.GetFiles(path, "*.review.json");
        Assert.Equal(7, files.Length);
        foreach (var file in files)
        {
            var name = Path.GetFileName(file).Split('.')[0];
            var step = Enum.Parse<AiStepType>(name);
            var response = JsonSerializer.Deserialize<AIResponse>(File.ReadAllText(Path.Combine(path, $"{name}.{name}.json")), JsonSerializerOptions.Web)!;
            var route = WorkflowPlan.ForStep(step)!;
            Assert.NotNull(StepOutputSchemas.Normalize((int)step, response.Content, route));
        }
    }

    [PaidFact]
    public async Task GenerateAndReviewFictionalExamples()
    {
        var root = Environment.GetEnvironmentVariable("LEGAL_FIXTURE_ROOT")!;
        var dir = Path.Combine(root, "output", "legal-knowledge");
        var output = Directory.CreateDirectory(Path.Combine(dir, "live-verified")).FullName;
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["LegalKnowledge:Enabled"] = "true",
            ["LegalKnowledge:Python"] = Environment.GetEnvironmentVariable("LEGAL_PYTHON"),
            ["LegalKnowledge:Data"] = dir,
            ["LegalKnowledge:Reader"] = Path.Combine(root, "scripts", "knowledge", "retrieve.py"),
            ["Gemini:ApiKey"] = Environment.GetEnvironmentVariable("TEST_GEMINI_KEY"),
            ["Gemini:Model"] = Environment.GetEnvironmentVariable("LEGAL_TEST_MODEL") ?? "gemini-3.1-flash-lite"
        }).Build();
        var scenarios = new (AiStepType Step, string Prompt, string Facts)[] {
            (AiStepType.AnalysisDefense,"defense-step3-analyze-defense","نزاع مدني. البائع يطلب إبطال بيع ملك الغير، نمثل المشتري المتمسك بالعقد. لم يرد ما يثبت إقرار المالك.\nDefense Title: انتفاء حق البائع في إبطال بيع ملك الغير"),
            (AiStepType.LawsuitLegalBasis,"lawsuit-step5-legal-basis","دعوى مدنية للمستأجر بطلب تسليم العين المؤجرة لعدم تسليمها صالحة للغرض المتفق عليه. المستأجر قدم عقد الإيجار وصورة الإنذار. تاريخ تطبيق القانون المعتمد: 2024-03-12"),
            (AiStepType.AppealBriefLegalBasis,"appeal-step5-legal-basis","استئناف مدني. رفضت أول درجة طلب المشتري إبطال بيع ملك الغير. السبب الأول الخطأ في صفة طالب الإبطال، المشتري هو المدعي ويتمسك بالإبطال. لا تضف أسبابًا."),
            (AiStepType.AdminComplaintViolation,"admin-step3-violation","شكوى إدارية. تلقى الموظف قرار إداري بنقله إلى فرع آخر. تقدم بتظلم مرفق بإيصال وطلب التحقيق. لم يذكر وجود رد."),
            (AiStepType.RulingAnalysisDefectEvaluation,"ruling-step3-evaluation","حكم مدني برفض التعويض عن الضرر المادي. أثبت الحكم وقوع التلف، ولم يتناول مستندات قيمته المشار إليها بالدفاع. المطلوب بحث أثر ذلك."),
            (AiStepType.LegalWarningBodyDraft,"warning-step2-body-draft","إنذار مدني. المشتري يطالب بتنفيذ التزام البائع بالتسليم بعد سداد الثمن. محل العقد نقل حق عيني بالعقار. تاريخ تطبيق القانون المعتمد: 2024-03-12"),
            (AiStepType.ExecRequestDrafting,"exec-step2-drafting","طلب تنفيذ حكم مدني بتسليم محل. الدائن يحمل السند التنفيذي. لا معلومات عن الإعلان أو وقف التنفيذ. المطلوب التسليم.")
        };
        var filter = Environment.GetEnvironmentVariable("LEGAL_STEPS");
        await Parallel.ForEachAsync(scenarios.Where(s => filter == null || filter.Split(',').Contains(s.Step.ToString())),
            new ParallelOptions { MaxDegreeOfParallelism = 3 }, async (s, ct) =>
            {
                await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
                    .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
                var http = new ClientFactory();
                var catalog = new OpenAiModelCatalog(db, http, config, new OpenAiKeyProtector(new EphemeralDataProtectionProvider()), NullLogger<OpenAiModelCatalog>.Instance);
                var factory = new AIProviderFactory(config, NullLogger<AIProviderFactory>.Instance, db,
                    new GeminiProvider(http, config, NullLogger<GeminiProvider>.Instance),
                    new OpenAIProvider(http, catalog, config, NullLogger<OpenAIProvider>.Instance));
                var route = WorkflowPlan.ForStep(s.Step)!;
                var path = Path.Combine(output, s.Step.ToString());
                var replay = Environment.GetEnvironmentVariable("LEGAL_REVIEW_FIXTURES") == "fiction-only";
                foreach (var suffix in replay ? new[] { ".error", ".review.json" } :
                    new[] { ".error", ".review.json", ".html", "." + s.Step + ".json", ".DefenseMemoDraft.json" })
                    File.Delete(path + suffix);
                async Task<string> Generate(AiStepType step, string prompt, string text)
                {
                    var input = Directory.GetFiles(Path.Combine(root, "mohamy-smart-backend", "Lawyer", "wwwroot", "prompts"), prompt + ".txt", SearchOption.AllDirectories).Single();
                    var response = await factory.GetProvider().SendChatCompletionAsync(await File.ReadAllTextAsync(input, ct), text,
                        new() { StepType = step, Model = await factory.GetModelForStepAsync(step), MaxTokens = 10000, Temperature = .05f }, ct);
                    if (!response.Succeeded || response.Data == null)
                    {
                        File.WriteAllText(path + ".error", step + " " + response.StatusCode);
                        return "";
                    }
                    File.WriteAllText(path + "." + step + ".json", AnalysisHelpers.SerializeForPrompt(response.Data));
                    return response.Data.Content;
                }
                var facts = "وقائع تدريبية وهمية بالكامل.\n" + s.Facts;
                var text = replay ? JsonSerializer.Deserialize<AIResponse>(
                    await File.ReadAllTextAsync(path + "." + s.Step + ".json", ct), JsonSerializerOptions.Web)!.Content
                    : await Generate(s.Step, s.Prompt, facts);
                if (text.Length == 0) return;
                var draft = AnalysisHelpers.PromptOutput(text);
                var usage = new Mock<IAiUsageTrackingService>();
                var audit = new WorkflowReview(factory, usage.Object);
                var report = await audit.CheckAsync(WorkflowReview.Input(route, facts, draft), Guid.NewGuid(), Guid.NewGuid(), ct);
                File.WriteAllText(path + ".review.json", AnalysisHelpers.SerializeForPrompt(new
                {
                    Model = config["Gemini:Model"],
                    Report = WorkflowReview.Read(report),
                    Usage = usage.Invocations.Single().Arguments[4]
                }));
                if (!replay && s.Step == AiStepType.AnalysisDefense)
                {
                    var html = await Generate(AiStepType.DefenseMemoDraft, "defense-step5-single-defense", facts + "\n" + draft);
                    if (html.Length > 0) File.WriteAllText(path + ".html", html);
                }
            });
        foreach (var s in scenarios.Where(s => filter == null || filter.Split(',').Contains(s.Step.ToString())))
        {
            var path = Path.Combine(output, s.Step.ToString());
            Assert.False(File.Exists(path + ".error"), s.Step.ToString());
            Assert.True(File.Exists(path + ".review.json"), s.Step.ToString());
            if (s.Step == AiStepType.AnalysisDefense) Assert.True(File.Exists(path + ".html"));
        }
    }
}
