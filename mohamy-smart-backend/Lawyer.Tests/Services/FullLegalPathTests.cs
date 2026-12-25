using Lawyer.API.Extensions;
using Lawyer.Application;
using Lawyer.Application.Common.Interface;
using Lawyer.Application.IServices;
using Lawyer.Application.Services.AI;
using Lawyer.Application.Services.Workflows;
using Lawyer.Core.Enum;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Lawyer.Infrastructure.Persistence.Repositories;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Moq;
using System.Text.Json;
using Xunit;

namespace Lawyer.Tests.Services;

public sealed class FullLegalPathTests
{
    private const string Model = "gemini-3.1-flash-lite";
    private sealed class LiveAttribute : FactAttribute
    {
        public LiveAttribute()
        {
            if (Environment.GetEnvironmentVariable("LEGAL_FULL_TEST") != "paid-fiction-only")
                Skip = "Requires explicit paid fictional tests";
        }
    }

    private static readonly Dictionary<string, string> Scenarios = new()
    {
        [WorkflowPlan.Defense] = "دعوى مدنية. نمثل المشتري المدعى عليه. يطلب البائع إبطال بيع ملك الغير لأنه لا يملك العقار. المشتري يتمسك ببقاء العقد. قدم البائع عقد البيع المؤرخ 2023-03-10 وشهادة تفيد ملكية شخص ثالث للعقار. لم يقدم إقرار من المالك. لا يوجد طلب من المشتري بإبطال البيع. المطلوب رفض الدعوى.",
        [WorkflowPlan.Statement] = "دعوى مدنية. يمثل المكتب المستأجر المدعي ضد المؤجر. المطلوب تسليم العين المؤجرة وملحقاتها صالحة للسكن. العقد المؤرخ 2024-01-03 مدته ثلاث سنوات ويخص الشقة ٢ بالعقار ١ بشارع التجربة بالجيزة. حل ميعاد التسليم يوم 2024-02-01 وامتنع المؤجر عن تسليم المفاتيح حتى الآن. سدد المستأجر الأجرة وأرفق العقد وإيصال السداد وإنذاراً مستلماً في 2024-02-10. لا يطلب تعويضا.",
        ["appeal-brief"] = "استئناف مدني. نمثل المشتري المدعي المستأنف ضد البائع. قضت محكمة الجيزة الابتدائية حضورياً بتاريخ 2024-03-02 برفض دعوى المشتري بطلب إبطال بيع ملك الغير وألزمته المصاريف. السبب الوحيد حسب الحكم أن المشتري لا صفة له لأن المالك الحقيقي هو صاحب الطلب وحده. قدم المشتري عقد البيع وشهادة ملكية للغير. المطلوب إلغاء الحكم والقضاء بالإبطال. لم يثبت إقرار المالك.",
        ["admin-complaint"] = "شكوى إدارية. الموكل موظف تقدم بشكوى إلى إدارة الشؤون القانونية بجهة العمل التجريبية للتحقيق في نقله إلى فرع آخر بموجب القرار رقم 17 لسنة 2024 في 2024-02-10 دون إبداء أسباب. تظلم في 2024-02-15 وأرفق صورة القرار وإيصال التظلم. لم يرد رد حتى 2024-03-12. طلب التحقيق والرد كتابة.",
        ["ruling-analysis"] = "حكم مدني حضوري بتاريخ 2024-03-02. نمثل المدعي. قضت المحكمة برفض طلب التعويض عن الضرر المادي وإلزام المدعي المصروفات. أثبتت إتلاف المنقولات ونسبة الفعل للخصم وسببيته وقالت إن الضرر لم يثبت. ولم تتناول فاتورة الإصلاح المقدمة بمبلغ عشرة آلاف جنيه والمتمسك بها صراحة في مذكرة المدعي. المطلوب تحليل الحكم دون افتراض وقائع.",
        ["legal-warning"] = "إنذار مدني. نمثل المشتري المنذر. يطالب البائع المنذر إليه بتنفيذ التزام البائع بالتسليم وفق عقد 2024-01-05 المتعلق بنقل حق عيني بالشقة ٢ بالعقار ١ شارع التجربة بالجيزة. تم سداد كامل الثمن بإيصال. كان موعد التسليم المتفق عليه 2024-03-01 ولم يسلمها. المطلوب تسليمها خلال خمسة أيام من إعلان الإنذار.",
        ["exec-request"] = "طلب تنفيذ حكم مدني بتسليم محل ٤ بالعقار ١ شارع التجربة بالجيزة. نمثل الدائن المحكوم له ضد المدين. صدر الحكم في 2024-01-03 وأصبح نهائيا. يتقدم الدائن إلى إدارة تنفيذ محكمة الجيزة الجزئية ويحمل الصورة التنفيذية المذيلة بالصيغة التنفيذية ومحضر إعلان السند التنفيذي في 2024-02-20. يطلب التنفيذ العيني للتسليم فقط. لم يصدر وقف تنفيذ حسب الوقائع."
    };
    private sealed class TestTransport(string folder) : DelegatingHandler(new HttpClientHandler())
    {
        private static readonly SemaphoreSlim Gate = new(1);
        private static long next;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            await Gate.WaitAsync(ct);
            try
            {
                var remaining = next - Environment.TickCount64;
                if (remaining > 0) await Task.Delay((int)remaining, ct);
                next = Environment.TickCount64 + 4300;
            }
            finally { Gate.Release(); }
            var response = await base.SendAsync(request, ct);
            if (response.IsSuccessStatusCode)
            {
                using var data = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
                if (data.RootElement.TryGetProperty("candidates", out var candidates))
                {
                    var text = candidates[0].GetProperty("content").GetProperty("parts")[0].GetProperty("text").GetString();
                    await File.WriteAllTextAsync(Path.Combine(folder, "response-" + DateTime.UtcNow.Ticks + ".txt"), text, ct);
                }
            }
            return response;
        }
    }

    private static ServiceProvider Services(string root, string data, string folder)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["contentRoot"] = Path.Combine(root, "mohamy-smart-backend", "Lawyer"),
            ["LegalKnowledge:Enabled"] = "true",
            ["LegalKnowledge:Data"] = data,
            ["LegalKnowledge:Reader"] = Path.Combine(root, "scripts", "knowledge", "retrieve.py"),
            ["LegalKnowledge:Python"] = Path.Combine(data, "reader-env", "bin", "python"),
            ["Gemini:ApiKey"] = Environment.GetEnvironmentVariable("TEST_GEMINI_KEY"),
            ["Gemini:Model"] = Model
        }).Build();
        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(config);
        var host = new Mock<Microsoft.Extensions.Hosting.IHostEnvironment>();
        host.SetupGet(x => x.ContentRootPath).Returns(config["contentRoot"]!);
        host.SetupGet(x => x.EnvironmentName).Returns("Testing");
        services.AddSingleton(host.Object);
        services.AddLogging(b => b.AddConsole().SetMinimumLevel(LogLevel.Warning));
        services.AddHttpClient("Gemini").ConfigurePrimaryHttpMessageHandler(() => new TestTransport(folder));
        services.AddMemoryCache();
        services.AddHttpContextAccessor();
        services.AddApplication();
        var database = Guid.NewGuid().ToString();
        services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(database).ConfigureWarnings(w => w.Ignore(Microsoft.EntityFrameworkCore.Diagnostics.InMemoryEventId.TransactionIgnoredWarning)));
        services.AddIdentityCore<ApplicationUser>().AddEntityFrameworkStores<AppDbContext>();
        services.AddScoped<IApplicationDbContext>(s => s.GetRequiredService<AppDbContext>());
        services.AddScoped<IUnitOfWork, UnitOfWork>();
        services.AddSingleton<IOpenAiKeyProtector>(new OpenAiKeyProtector(new EphemeralDataProtectionProvider()));
        // No scheduler, user notifications, chat or OCR in this isolated worker.
        services.AddSingleton(Mock.Of<IAiJobNotificationService>());
        services.AddSingleton(Mock.Of<IAiJobService>());
        services.AddSingleton(Mock.Of<ISmartChatService>());
        services.AddSingleton(Mock.Of<ICaseOcrService>());
        return services.BuildServiceProvider();
    }

    [Live]
    public async Task RunAllStages()
    {
        var root = Environment.GetEnvironmentVariable("LEGAL_FIXTURE_ROOT")!;
        var data = Path.Combine(root, "output", "legal-knowledge");
        var filter = Environment.GetEnvironmentVariable("LEGAL_ROUTES")?.Split(',') ?? Scenarios.Keys.ToArray();
        var failures = new System.Collections.Concurrent.ConcurrentBag<string>();
        await Parallel.ForEachAsync(filter, new ParallelOptions { MaxDegreeOfParallelism = 3 }, async (route, ct) =>
        {

            var folder = Directory.CreateDirectory(Path.Combine(data, "expansion", "runs", route, Guid.NewGuid().ToString("N"))).FullName;
            await using var provider = Services(root, data, folder);
            try { await Run(provider, route, Scenarios[route], folder, ct); }
            catch (Exception ex) { File.WriteAllText(Path.Combine(folder, "failure.txt"), ex.GetType().Name + " " + ex.Message.Split('?')[0]); failures.Add(route); }
        });
        Assert.True(failures.IsEmpty, string.Join(", ", failures));
    }

    private static async Task Run(ServiceProvider provider, string route, string scenario, string folder, CancellationToken ct)
    {
        await using var scope = provider.CreateAsyncScope();
        var sp = scope.ServiceProvider;
        var db = sp.GetRequiredService<AppDbContext>();
        var plan = sp.GetRequiredService<WorkflowPlan>();
        _ = sp.GetRequiredService<IAiJobWorker>();
        var points = sp.GetRequiredService<IAiPointAccountingService>();
        var uid = Guid.NewGuid();
        var owner = new Core.Models.Lawyer { Id = Guid.NewGuid(), ApplicationUserId = uid, ApplicationUser = new ApplicationUser { Id = uid, UserName = "legal-test" } };
        var sub = new LawyerSubscription { Id = Guid.NewGuid(), Lawyer = owner, Subscription = new Subscription { Id = 109, Name = "اختبار", AiRequestsLimit = 150, DurationDays = 20 }, StartDate = DateTime.UtcNow.AddDays(-1), EndDate = DateTime.UtcNow.AddDays(10) };
        var facts = "بيانات وهمية للتجربة. تاريخ تطبيق القانون المعتمد: 2024-03-12\nالموكل: سامح التجريبي. الخصم: كامل الافتراضي. رقم القضية 47 لسنة 2024.\n" + scenario;
        var c = new Case { Id = Guid.NewGuid(), Lawyer = owner, Title = "تجربة وهمية", Number = "47 لسنة 2024", Facts = facts, ClientName = "سامح التجريبي", ApponentName = "كامل الافتراضي", Court = route == "admin-complaint" ? "جهة العمل التجريبية" : "محكمة الجيزة الابتدائية", CaseType = new CaseType { Id = 1999, Title = route == "admin-complaint" ? "إداري" : "مدني" } };
        var run = new WorkflowExecution { Case = c, Workflow = route, UserId = uid, RunId = Guid.NewGuid().ToString(), State = ExecutionState.Running };
        WorkflowBase? version = route switch
        {
            "appeal-brief" => new AppealWorkflow(),
            "admin-complaint" => new AdminComplaintWorkflow(),
            "ruling-analysis" => new RulingAnalysisWorkflow(),
            "legal-warning" => new LegalWarningWorkflow(),
            "exec-request" => new ExecRequestWorkflow(),
            _ => null
        };
        if (version != null) { version.Case = c; version.LawyerId = uid.ToString(); version.RunId = run.RunId; version.RowVersion = [1]; db.Add(version); run.WorkflowId = version.Id; }
        db.AddRange(sub, run);
        await db.SaveChangesAsync(ct);
        var clarify = await sp.GetRequiredService<IClarifyFactsService>().EvaluateFactsGapsAsync(new() { CaseId = c.Id, SelectedFacts = [facts], Workflow = route }, uid.ToString(), ct);
        Assert.True(clarify.Succeeded, clarify.Message);
        File.WriteAllText(Path.Combine(folder, "00-clarify.json"), JsonSerializer.Serialize(clarify.Data));
        foreach (var question in clarify.Data!.Questions) facts += "\n" + question.QuestionText + " الإجابة: غير معلوم";
        run.SelectionJson = JsonSerializer.Serialize(new WorkflowSelection([facts]));
        var done = new List<AiStepType>();
        for (int i = 1; i <= 30; i++)
        {
            var input = await plan.NextAsync(run, ct);
            await db.SaveChangesAsync(ct);
            if (input == null) break;
            var step = input.StepType;
            Assert.False(done.Contains(step) && step != AiStepType.AnalysisDefense, "Repeated " + step);
            var job = new AiJob { CaseId = c.Id, StepType = step, RunId = input.RunId, WorkflowType = input.WorkflowType, StepNumber = input.StepNumber };
            db.AiJobs.Add(job);
            run.JobId = job.Id;
            var hold = await points.ReserveJobStartAsync(job, owner.Id, ct);
            Assert.True(hold.Succeeded, hold.Message);
            await db.SaveChangesAsync(ct);
            await using (var stepScope = provider.CreateAsyncScope())
                await stepScope.ServiceProvider.GetRequiredService<IAiJobWorker>().ProcessAsync(job.Id, input.InputJson, ct);
            if (version != null) await db.Entry(version).ReloadAsync(ct);
            await db.Entry(sub).ReloadAsync(ct);
            await db.Entry(job).ReloadAsync(ct);
            Assert.True(job.Status == AiJobStatus.Completed, $"{route} {step}: {job.Status} {job.ErrorMessage}");
            Assert.Equal(1, job.ChargedPoints);
            done.Add(step);
            File.WriteAllText(Path.Combine(folder, $"{i:D2}-{step}.json"), job.ResultJson!);
            if (step == AiStepType.WorkflowReview)
            {
                run.Report = job.ResultJson;
                var questions = WorkflowReview.Questions(WorkflowReview.Read(run.Report!));
                run.Decisions = JsonSerializer.Serialize(questions.Select(_ => new ReviewResolution("omit", null)));
            }
            await db.SaveChangesAsync(ct);
        }
        Assert.Contains(AiStepType.WorkflowReview, done);
        foreach (var stage in WorkflowPlan.Definition(route)!.Steps) Assert.Contains(stage.StepType, done);
        if (route == WorkflowPlan.Statement) File.WriteAllText(Path.Combine(folder, "claim.json"), db.AiJobs.Single(j => j.StepType == AiStepType.StatementOfClaimsDraft).ResultJson!);
        await db.Entry(sub).ReloadAsync(ct);
        Assert.Equal(done.Count + 1, sub.UsedAiRequests);
        File.WriteAllText(Path.Combine(folder, "passed.json"), JsonSerializer.Serialize(new { route, Model, steps = done.Select(x => x.ToString()), points = sub.UsedAiRequests }));
    }
}
