using Lawyer.Application.Services.Workflows;
using Lawyer.Controllers.Base;
using Lawyer.Application.IServices;
using Lawyer.Core.Enum;
using Lawyer.Core.Models;
using Lawyer.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;

namespace Lawyer.Controllers;

[Route("api/v1/workflow-executions")]
[Authorize]
public sealed class WorkflowExecutionsController(AppDbContext db, WorkflowPlan plan, IAiPointAccountingService points) : AppControllerBase
{
    private IQueryable<WorkflowExecution> Mine()
    {
        var userId = GetUserId();
        return db.WorkflowExecutions.Where(x => !x.Archived && x.UserId == userId && x.Case.Lawyer.ApplicationUserId == userId);
    }

    private static object ViewOf(WorkflowExecution x, bool details)
    {
        var plan = WorkflowPlan.Definition(x.Workflow)!;
        var index = x.Workflow == WorkflowPlan.Statement && x.Step > 4 ? x.Step - 2 : x.Step - 1;
        var reviewStep = x.Step is WorkflowReview.BeforeAssembly or WorkflowReview.LegacyReview;
        var remaining = reviewStep ? (x.Step == WorkflowReview.LegacyReview ? 1 : 2)
            : Math.Max(1, plan.Steps.Count - Math.Max(0, index) + (x.Report == null ? 1 : 0)) +
            (x.Workflow == WorkflowPlan.Defense ? Math.Max(0, x.DefenseCount - x.Analyzed - 1) : 0);
        // Only legacy export corrections need to reach the editor. New answers are applied before assembly.
        var legacy = x.Step == WorkflowReview.LegacyReview;
        var report = reviewStep && x.Report != null && (x.State == ExecutionState.Review && (details || legacy) ||
            legacy && details && x.State == ExecutionState.Completed) ? WorkflowReview.Read(x.Report) : null;
        var audit = details && x.Report != null && x.State is ExecutionState.Review or ExecutionState.Completed
            ? report ?? WorkflowReview.Read(x.Report) : null;
        var questions = report == null ? null : WorkflowReview.Questions(report);
        var sourceOnly = legacy && questions is { Length: 0 };
        var decisions = details && report != null && x.Decisions != null
            ? JsonSerializer.Deserialize<ReviewResolution[]>(x.Decisions) : null;
        var elapsed = (DateTime.UtcNow - (x.StartedAt ?? DateTime.UtcNow)).TotalSeconds;
        var seconds = x.Points > 0 ? Math.Clamp(elapsed / x.Points, 8, 145) : 45;
        return new
        {
            x.Id, x.CaseId, caseTitle = x.Case.Title, x.Workflow, x.WorkflowId, x.RunId, title = plan.Name,
            etaMinutes = x.State == ExecutionState.Running ? (int?)Math.Ceiling(remaining * seconds / 60) : null,
            knowledge = audit?.Sources is not null || audit?.LegalNotes is not null
                ? new { sources = audit.Sources ?? [], notes = audit.LegalNotes ?? [] } : null,
            report = details && questions is { Length: > 0 } ? new { findings = questions } : null,
            decisions = sourceOnly ? null : decisions?.Where((_, i) => i < report!.Findings.Length && !WorkflowReview.IsSourceCheck(report.Findings[i])),
            stepLabel = reviewStep ? "مراجعة الوقائع والطلبات" : x.Step == 7 ? "تجميع الصحيفة" : plan.Steps.ElementAtOrDefault(index)?.DisplayName ?? "تجهيز المسار",
            state = sourceOnly ? nameof(ExecutionState.Completed) : x.State.ToString(),
            x.Step, x.DefenseCount, x.Analyzed, x.Points, x.UpdatedAt,
            message = sourceOnly ? "المسودة جاهزة." : legacy && x.State == ExecutionState.Review ? "أجب عن ملاحظات الوقائع والطلبات." : x.Message,
            pending = x.JobId.HasValue || x.ParallelJobId.HasValue, selection = details ? JsonSerializer.Deserialize<WorkflowSelection>(x.SelectionJson) : null
        };
    }

    [HttpGet]
    public async Task<IActionResult> Recent(CancellationToken ct, string? search = null, ExecutionState? state = null, int limit = 30)
    {
        var query = Mine().AsNoTracking().Where(x => x.State != ExecutionState.Ready);
        if (state != null) query = query.Where(x => x.State == state);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var routes = new[] { WorkflowPlan.Defense, WorkflowPlan.Statement, "appeal-brief", "admin-complaint", "ruling-analysis", "exec-request", "legal-warning" }
                .Where(route => WorkflowPlan.Definition(route)!.Name.Contains(search.Trim())).ToList();
            query = query.Where(x => x.Case.Title.Contains(search.Trim()) || x.Case.Number.Contains(search.Trim()) || routes.Contains(x.Workflow));
        }
        var list = await query.Include(x => x.Case)
            .OrderByDescending(x => x.State == ExecutionState.Running || x.State == ExecutionState.WaitingForPoints || x.State == ExecutionState.Paused)
            .ThenByDescending(x => x.UpdatedAt).Take(Math.Clamp(limit, 1, 500)).ToListAsync(ct);
        return Ok(new { data = list.Select(x => ViewOf(x, false)) });
    }

    [HttpGet("{caseId:guid}/{workflow}/{runId}")]
    public async Task<IActionResult> Get(Guid caseId, string workflow, string runId, CancellationToken ct)
    {
        var item = await Mine().Include(x => x.Case).AsNoTracking()
            .SingleOrDefaultAsync(x => x.CaseId == caseId && x.Workflow == workflow && x.RunId == runId, ct);
        return Ok(new { data = item == null ? null : ViewOf(item, true) });
    }

    [HttpPost("{caseId:guid}/{workflow}/{runId}")]
    public async Task<IActionResult> Save(Guid caseId, string workflow, string runId, [FromBody] WorkflowSelection selection,
        [FromQuery] bool start, CancellationToken ct)
    {
        if (WorkflowPlan.Definition(workflow) == null || runId.Length > 100 ||
            selection.SelectedFacts is not { Length: <= 5000 } || (start && selection.SelectedFacts.Length == 0) || selection.SelectedFacts.Any(string.IsNullOrWhiteSpace) ||
            selection.Text.Length > 250000 || selection.Review?.Length > 250000)
            return BadRequest(new { message = "راجع الوقائع المختارة ونسخة المسار." });
        var user = GetUserId();
        var entity = await db.Cases.SingleOrDefaultAsync(x => x.Id == caseId && x.IsActive && x.Lawyer.ApplicationUserId == user, ct);
        if (entity == null) return NotFound();
        await using var write = await db.Database.BeginTransactionAsync(ct);
        if (db.Database.IsSqlServer())
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT Id FROM Cases WITH (UPDLOCK, ROWLOCK) WHERE Id={caseId}", ct);
        var existing = await Mine().SingleOrDefaultAsync(x => x.CaseId == caseId && x.Workflow == workflow && x.RunId == runId, ct);
        if (existing?.StartedAt != null && !JsonSerializer.Deserialize<WorkflowSelection>(existing.SelectionJson)!.SelectedFacts.SequenceEqual(selection.SelectedFacts))
            return Conflict(new { message = "تغيّرت الوقائع. ابدأ نسخة جديدة حتى لا تختلط النتائج." });
        if (start && !ReviewedFacts.Valid(selection, entity, workflow))
            return Conflict(new { message = "راجع الوقائع وأكّد كل إجابة أو اختر غير معلوم قبل التشغيل." });
        if (existing is { State: ExecutionState.Cancelled, Report: not null } && existing.Step != WorkflowReview.LegacyReview)
        {
            // A cancelled final generation can resume with its original, already reviewed selection.
            if (start)
            {
                existing.Failures = 0;
                existing.Transition(ExecutionState.Running);
                await db.SaveChangesAsync(ct);
                await write.CommitAsync(ct);
            }
            return Ok(new { data = ViewOf(existing, true) });
        }
        if (existing != null && (existing.Report != null || existing.ParallelJobId != null || existing.JobId != null || existing.State is not (ExecutionState.Ready or ExecutionState.Cancelled or ExecutionState.Review)))
            return Ok(new { data = ViewOf(existing, true) });

        int? version = null;
        if (workflow is WorkflowPlan.Defense or WorkflowPlan.Statement)
        {
            if (runId != caseId.ToString()) return BadRequest();
        }
        else
        {
            var current = await plan.FindVersionAsync(workflow, caseId, runId, ct);
            if (current == null || current.Status != Core.Enum.WorkflowStatus.InProgress)
                return Conflict(new { message = "هذه النسخة لم تعد قيد العمل." });
            version = current.Id;
        }
        var item = existing ?? new WorkflowExecution { CaseId = caseId, Case = entity, UserId = user,
            Workflow = workflow, WorkflowId = version, RunId = runId };
        if (existing == null) db.WorkflowExecutions.Add(item);
        item.SelectionJson = JsonSerializer.Serialize(selection);
        if (start)
        {
            item.StartedAt ??= DateTime.UtcNow;
            item.EmailRequested = selection.Email;
            item.Failures = 0;
            item.Transition(ExecutionState.Running);
        }
        try { await db.SaveChangesAsync(ct); await write.CommitAsync(ct); }
        catch (DbUpdateException)
        {
            await write.RollbackAsync(ct);
            var winner = await Mine().AsNoTracking().Include(x => x.Case)
                .SingleOrDefaultAsync(x => x.CaseId == caseId && x.Workflow == workflow && x.RunId == runId, ct);
            if (winner == null || winner.State == ExecutionState.Ready) return Conflict();
            return Ok(new { data = ViewOf(winner, true) });
        }
        return Ok(new { data = ViewOf(item, true) });
    }

    [HttpPost("{id:guid}/decisions")]
    public async Task<IActionResult> Decide(Guid id, [FromBody] ReviewResolution[] answers, CancellationToken ct)
    {
        var row = await Mine().Include(x => x.Case).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (row?.Report == null || row.State != ExecutionState.Review ||
            row.Step is not (WorkflowReview.BeforeAssembly or WorkflowReview.LegacyReview)) return Conflict();
        var report = WorkflowReview.Read(row.Report);
        var questions = WorkflowReview.Questions(report);
        if (answers.Length != questions.Length || answers.Any(a => a == null ||
            a.Action is not ("confirm" or "omit" or "replace") ||
            (a.Action == "replace" && string.IsNullOrWhiteSpace(a.Value)) || a.Value?.Length > 2000)) return BadRequest();
        row.Report = JsonSerializer.Serialize(report with { Findings = questions }, Application.Common.JsonOptions.Serialize);
        row.Decisions = JsonSerializer.Serialize(answers);
        if (row.Step == WorkflowReview.LegacyReview)
        {
            row.FinishedAt ??= DateTime.UtcNow;
            row.Transition(ExecutionState.Completed, "تمت مراجعة الملاحظات مع المحامي.");
        }
        else row.Transition(ExecutionState.Running, "تم حفظ إجاباتك. جارٍ تجهيز الصياغة النهائية.");
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { return Conflict(); }
        return Ok(new { data = ViewOf(row, true) });
    }

    [HttpGet("analytics")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Analytics(CancellationToken ct, int days = 30)
    {
        var from = DateTime.UtcNow.AddDays(-Math.Clamp(days, 1, 90));
        var runs = await db.WorkflowExecutions.AsNoTracking().Where(x => x.StartedAt >= from)
            .OrderByDescending(x => x.StartedAt).Select(x => new { x.Id, x.Workflow, x.State, x.StartedAt, x.FinishedAt, x.UpdatedAt,
                x.Points, x.AttemptsFailed, x.DefenseCount, x.Step, x.Case.LawyerId }).ToListAsync(ct);
        var costs = await db.Set<AiUsageRecord>().AsNoTracking().Where(x => x.CreatedAt >= from && x.WorkflowRunId != null && x.WorkflowType != null)
            .GroupBy(x => x.WorkflowRunId!).Select(g => new { id = g.Key, cost = g.Sum(x => x.EstimatedCostUsd), tokens = g.Sum(x => (long)x.TotalTokens) })
            .ToDictionaryAsync(x => x.id, ct);
        return Ok(new { data = runs.Select(x => new { x.Id, title = WorkflowPlan.Definition(x.Workflow)!.Name, x.StartedAt, x.Points,
            x.AttemptsFailed, x.DefenseCount, x.Step, x.LawyerId, state = x.State.ToString(),
            seconds = (int?)((x.FinishedAt ?? (x.State == ExecutionState.Cancelled ? x.UpdatedAt : (DateTime?)null)) - x.StartedAt)?.TotalSeconds,
            usage = costs.GetValueOrDefault(x.Id.ToString()) }) });
    }

    [HttpPost("{id:guid}/{actionName}")]
    public async Task<IActionResult> Control(Guid id, string actionName, CancellationToken ct)
    {
        var item = await Mine().Include(x => x.Case).SingleOrDefaultAsync(x => x.Id == id, ct);
        if (item == null) return NotFound();
        if (!item.Control(actionName)) return Conflict(new { message = "تغيّرت حالة التشغيل. راجع حالة المسار." });
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        try
        {
            if (actionName == "cancel")
            {
                var pending = await db.AiJobs.Where(j => j.Id == item.JobId || j.Id == item.ParallelJobId).ToListAsync(ct);
                foreach (var job in pending)
                {
                    if (job.Status == AiJobStatus.Completed) { item.Points += job.ChargedPoints; continue; }
                    if (job.Status is not (AiJobStatus.Processing or AiJobStatus.Queued)) continue;
                    job.Status = AiJobStatus.Failed;
                    job.ErrorCode = "Cancelled";
                    job.ErrorMessage = "تم إلغاء التحليل بواسطة المستخدم";
                    job.CompletedAt = DateTime.UtcNow;
                    var restored = await points.MarkNoChargeAsync(job, item.Case.LawyerId, AiPointReasonCode.Cancelled, "أُلغي الطلب واستُرد الحجز.", ct);
                    if (!restored.Succeeded) return Conflict();
                }
                item.JobId = item.ParallelJobId = null;
                item.PendingInput = item.ParallelInput = null;
                await db.SaveChangesAsync(ct);
                await tx.CommitAsync(ct);
                foreach (var job in pending) ActiveWorkflowJobs.Stop(job.Id);
            }
            else { await db.SaveChangesAsync(ct); await tx.CommitAsync(ct); }
        }
        catch (DbUpdateConcurrencyException) { return Conflict(new { message = "تغيّرت حالة التشغيل. حاول مرة أخرى." }); }
        return Ok(new { data = ViewOf(item, true) });
    }
}
