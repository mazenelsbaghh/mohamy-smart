using Lawyer.Application.Common;
using Lawyer.Application.IServices;
using Lawyer.Application.Services;
using Lawyer.Controllers.Base;
using Lawyer.Core.Exceptions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.ComponentModel.DataAnnotations;

namespace Lawyer.Controllers;

[Route("api/v1/office")]
[Authorize(Roles = "Lawyer")]
public class OfficeController(OfficeOperationsService office, ILawyerIdResolver resolver,
    IUserContextProvider user, OfficeRegisterService records, OfficeReports reports, OfficeAccess access, OfficePractice practice, OfficeDigest digest) : AppControllerBase
{
    private async Task<IActionResult> WithOwner(Func<Guid, Task<IActionResult>> action, CancellationToken ct)
    {
        var owner = await resolver.ResolveAsync(user.GetCurrentContext(), null, ct);
        if (!owner.Succeeded) return CreateResponse(owner);
        if (!HttpMethods.IsGet(Request.Method) && !(await access.Status(owner.Data, ct)).CanWrite)
            return StatusCode(402, new { message = "إدارة المكتب متاحة للقراءة والتصدير. جدّد اشتراك المكتب أو الذكاء الاصطناعي للحفظ." });
        return await action(owner.Data);
    }

    [HttpGet("digest")]
    public Task<IActionResult> Digest(CancellationToken ct) => WithOwner(async owner =>
        CreateResponse(Result<bool>.Success(data: await digest.Enabled(owner,ct))),ct);

    [HttpPut("digest")]
    public async Task<IActionResult> SetDigest([FromBody] bool enabled, CancellationToken ct)
    {
        var owner = await resolver.ResolveAsync(user.GetCurrentContext(), null, ct);
        if (!owner.Succeeded) return CreateResponse(owner);
        if (enabled && !(await access.Status(owner.Data, ct)).CanWrite)
            return StatusCode(402, new {message = "جدّد الاشتراك لتفعيل التذكير."});
        return await digest.Set(owner.Data, enabled, ct) ? Ok(new {data = enabled})
            : BadRequest(new {message = "يلزم بريد إلكتروني مؤكد لتفعيل التذكير."});
    }

    [HttpGet("access")]
    public Task<IActionResult> Access(CancellationToken ct) => WithOwner(async id =>
        CreateResponse(Result<OfficeEntitlement>.Success(await access.Status(id, ct))), ct);

    [HttpPost("sessions/{id:guid}/result")]
    public Task<IActionResult> Finish(Guid id, SessionResult input, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(await practice.Finish(owner, id, input, ct)), ct);

    [HttpPost("counts")]
    public Task<IActionResult> Reconcile(CountInput input, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(await practice.Reconcile(owner, input, ct)), ct);

    [HttpPost("import")]
    public Task<IActionResult> Import(Transfer input, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(await practice.Import(owner, input, ct)), ct);

    [HttpPut("ledger/{id:guid}/void")]
    public Task<IActionResult> Void(Guid id, VoidInput input, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(await records.Void(owner, id, input, ct)), ct);

    [HttpPut("fees/{id:guid}")]
    public Task<IActionResult> Reschedule(Guid id, RescheduleInput input, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(await records.Reschedule(owner, id, input, ct)), ct);

    [HttpGet("counts")]
    public Task<IActionResult> Counts(CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(Result<object>.Success(await practice.Counts(owner, ct))), ct);

    [HttpGet("search")]
    public Task<IActionResult> Search([FromQuery] string? q, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(Result<object>.Success(await practice.Search(owner, q, ct))), ct);

    [HttpGet("clients/{id:guid}/summary")]
    public Task<IActionResult> ClientSummary(Guid id, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(Result<object>.Success(await practice.ClientSummary(owner, id, ct))), ct);

    [HttpGet("directory")]
    public Task<IActionResult> Directory(CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(Result<object>.Success(await practice.Directory(owner, ct))), ct);

    [HttpGet("cases/{id:guid}/timeline")]
    public Task<IActionResult> Timeline(Guid id, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(Result<object>.Success(await practice.Timeline(owner, id, ct))), ct);

    [HttpGet("due-count")]
    public Task<IActionResult> DueCount(CancellationToken ct) => WithOwner(async id =>
        CreateResponse(Result<int>.Success(await office.DueCount(id, DateTimeOffset.UtcNow, ct))), ct);

    [HttpGet("priorities")]
    public Task<IActionResult> Priorities(CancellationToken ct) => WithOwner(async id =>
        CreateResponse(Result<OfficePriorities>.Success(await office.Priorities(id, DateTimeOffset.UtcNow, ct))), ct);

    [HttpGet("export")]
    [ResponseCache(NoStore = true)]
    public Task<IActionResult> Export(CancellationToken ct) =>
        WithOwner(async id => Ok(new { data = await office.Export(id, GetUserId(), ct) }), ct);

    [HttpGet("archive/{section}")]
    public Task<IActionResult> Archive(string section, [FromQuery, Range(1, 1000000)] int page, CancellationToken ct) =>
        WithOwner(async id => section is "gaps" or "completed" && page > 0
            ? Ok(new { data = await office.Archive(id, section, page, ct) }) : BadRequest(), ct);

    [HttpGet("board")]
    public Task<IActionResult> Board(CancellationToken ct, [FromQuery, Range(7, 365)] int idleDays = 30, [FromQuery] bool compact = false) => WithOwner(async id =>
        CreateResponse(Result<OfficeBoard>.Success(await office.Board(id, DateTimeOffset.UtcNow, ct, idleDays, compact))), ct);

    [HttpGet("alerts")]
    public Task<IActionResult> Alerts(CancellationToken ct, [FromQuery] bool includeDueCount = true) => WithOwner(async id =>
    {
        var now = DateTimeOffset.UtcNow;
        int? count = includeDueCount ? await office.DueCount(id, now, ct) : null;
        return CreateResponse(Result<OfficeAlerts>.Success(await reports.Alerts(id, now, count, ct)));
    }, ct);

    [HttpGet("register/{section}")]
    public Task<IActionResult> Register(string section, [FromQuery] Guid? client, CancellationToken ct) =>
        WithOwner(async id => CreateResponse(await records.Get(id, client, section, ct)), ct);

    [HttpGet("cases/{caseId:guid}/summary")]
    public Task<IActionResult> CaseSummary(Guid caseId, CancellationToken ct) => WithOwner(async id =>
    {
        var info = await reports.CaseSummary(id, caseId, ct);
        if (info == null) return NotFound();
        return CreateResponse(Result<CaseRegisterSummary>.Success(info));
    }, ct);

    [HttpGet("summary")]
    public Task<IActionResult> Summary([FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct) =>
        WithOwner(async id =>
        {
            if (from == default || to < from || to.DayNumber - from.DayNumber > 365 || to == DateOnly.MaxValue)
                return BadRequest("راجع فترة التقرير.");
            return CreateResponse(Result<OfficeSummary>.Success(await reports.Summary(id, from, to, ct)));
        }, ct);

    [HttpPost("cash")]
    public Task<IActionResult> Cash(CashInput input, CancellationToken ct) =>
        WithOwner(async id => CreateResponse(await records.Cash(id, input, ct)), ct);

    [HttpPost("clients/{client:guid}/fees")]
    public Task<IActionResult> Agreement(Guid client, AgreementInput input, CancellationToken ct) =>
        WithOwner(async id => CreateResponse(await records.Agreement(id, client, input, ct)), ct);

    [HttpPost("clients/{client:guid}/fees/{fee:guid}/payments")]
    public Task<IActionResult> Collect(Guid client, Guid fee, PaymentInput input, CancellationToken ct) =>
        WithOwner(async id => CreateResponse(await records.Collect(id, client, fee, input, ct)), ct);

    [HttpPost("clients/{client:guid}/originals")]
    public Task<IActionResult> Receive(Guid client, OriginalInput input, CancellationToken ct) =>
        WithOwner(async id => CreateResponse(await records.Receive(id, client, input, ct)), ct);

    [HttpPut("clients/{client:guid}/originals/{document:guid}/return")]
    public Task<IActionResult> Return(Guid client, Guid document, ReturnInput input, CancellationToken ct) =>
        WithOwner(async id => CreateResponse(await records.Return(id, client, document, input, ct)), ct);

    [HttpPost("clients/{client:guid}/contacts")]
    public Task<IActionResult> Contact(Guid client, ContactInput input, CancellationToken ct) =>
        WithOwner(async id => CreateResponse(await records.Contact(id, client, input, ct)), ct);

    [HttpGet("history")]
    public Task<IActionResult> History([FromQuery, Range(1, 1000000)] int page, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(Result<List<Core.Models.OfficeActivity>>.Success(
            await office.History(owner, GetUserId(), page, ct))), ct);

    [HttpGet("reminders")]
    public Task<IActionResult> Reminders(CancellationToken ct) => WithOwner(async id =>
        CreateResponse(Result<List<OfficeReminder>>.Success(await office.Reminders(id, ct))), ct);

    [HttpPut("reminders/{kind}/{id:guid}")]
    public Task<IActionResult> SetReminder(string kind, Guid id, ReminderChange input, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(await office.SetReminder(owner, kind, id, input, ct)), ct);

    [HttpGet("cases/{caseId:guid}/tasks")]
    public Task<IActionResult> CaseTasks(Guid caseId, CancellationToken ct) => WithOwner(async owner =>
        CreateResponse(Result<List<OfficeTaskRow>>.Success(await office.CaseTasks(owner, caseId, ct))), ct);

    [HttpPost("tasks")]
    public Task<IActionResult> AddTask(OfficeTaskInput input, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(await office.AddTask(owner, input, ct)), ct);

    [HttpPut("tasks/{id:guid}")]
    public Task<IActionResult> UpdateTask(Guid id, OfficeTaskChange input, CancellationToken ct) =>
        WithOwner(async owner => CreateResponse(await office.UpdateTask(owner, id, input, ct)), ct);
}
