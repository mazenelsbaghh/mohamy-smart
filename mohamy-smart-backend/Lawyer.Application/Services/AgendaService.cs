using Lawyer.Application.Common.Interface;
using Lawyer.Application.IServices;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models.Agenda;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using System;
using Lawyer.Application.DTOs.Session;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace Lawyer.Application.Services
{
    public class AgendaService : IAgendaService
    {
        private readonly IApplicationDbContext _context;

        public AgendaService(IApplicationDbContext context)
        {
            _context = context;
        }

        public async Task<Result<AgendaItem>> CreateAgendaItemAsync(AgendaItem item)
        {
            try
            {
                item.Created = DateTime.UtcNow;
                _context.AgendaItems.Add(item);
                if (item is SessionAgendaItem && item.Status is AgendaStatus.Completed or AgendaStatus.Postponed)
                    await SyncSessionTask(item);
                await _context.SaveChangesAsync();
                
                return Result<AgendaItem>.Success(item);
            }
            catch (Exception ex)
            {
                return Result<AgendaItem>.Error(System.Net.HttpStatusCode.InternalServerError, "An error occurred while creating the agenda item.");
            }
        }

        public async Task<Result<AgendaItem>> UpdateAgendaItemAsync(Guid id, AgendaItem item)
        {
            try
            {
                var existing = await _context.AgendaItems.FirstOrDefaultAsync(a => a.Id == id);
                if (existing == null)
                    return Result<AgendaItem>.Error(System.Net.HttpStatusCode.NotFound, "عنصر الأجندة غير موجود.");
                if (existing.CaseId != item.CaseId)
                    return Result<AgendaItem>.Error(System.Net.HttpStatusCode.BadRequest, "عنصر الأجندة لا يتبع القضية المحددة.");

                var previousStatus = existing.Status;
                existing.Title = item.Title;
                existing.Date = item.Date;
                existing.EndDate = item.EndDate;
                existing.Status = item.Status;

                if (existing is SessionAgendaItem existingSession && item is SessionAgendaItem session)
                {
                    existingSession.SessionType = session.SessionType;
                    existingSession.CourtName = session.CourtName;
                    existingSession.PreviousSessionId = session.PreviousSessionId;
                    existingSession.PostponementReason = session.PostponementReason;
                    existingSession.PreviousDecision = session.PreviousDecision;
                    existingSession.AssignedLawyerId = session.AssignedLawyerId;
                }
                else if (existing is ActionAgendaItem existingAction && item is ActionAgendaItem action)
                {
                    existingAction.ActionType = action.ActionType;
                    existingAction.ExecutionDetails = action.ExecutionDetails;
                    existingAction.Location = action.Location;
                }
                else
                {
                    return Result<AgendaItem>.Error(System.Net.HttpStatusCode.BadRequest, "لا يمكن تغيير نوع عنصر الأجندة بعد إنشائه.");
                }

                if (previousStatus != existing.Status && existing is SessionAgendaItem)
                    await SyncSessionTask(existing);
                await _context.SaveChangesAsync();
                return Result<AgendaItem>.Success(existing);
            }
            catch (Exception)
            {
                return Result<AgendaItem>.Error(System.Net.HttpStatusCode.InternalServerError, "An error occurred while updating the agenda item.");
            }
        }

        private async Task SyncSessionTask(AgendaItem item)
        {
            var owner = await _context.Cases.Where(c => c.Id == item.CaseId && c.IsActive)
                .Select(c => (Guid?)c.LawyerId).SingleOrDefaultAsync();
            if (owner == null) return;
            var task = await _context.LawyerTasks.SingleOrDefaultAsync(t => t.SourceAgendaId == item.Id && t.LawyerId == owner);
            if (task?.CompletedAt != null) return;
            if (item.Status is not (AgendaStatus.Completed or AgendaStatus.Postponed))
            {
                if (task != null) task.IsActive = false;
                return;
            }
            if (task == null)
            {
                task = new LawyerTask { SourceAgendaId = item.Id, CaseId = item.CaseId, LawyerId = owner.Value };
                _context.LawyerTasks.Add(task);
            }
            task.IsActive = true;
            task.Date = OfficeDates.Today.ToDateTime(TimeOnly.MinValue);
            task.Title = (item.Status == AgendaStatus.Postponed ? "تأكيد موعد التأجيل · " : "متابعة قرار الجلسة · ") +
                (item.Title.Length > 300 ? item.Title[..300] : item.Title);
        }

        public async Task<Result<bool>> DeleteAgendaItemAsync(Guid id, Guid caseId)
        {
            try
            {
                var existing = await _context.AgendaItems.FirstOrDefaultAsync(a => a.Id == id);
                if (existing == null)
                    return Result<bool>.Error(System.Net.HttpStatusCode.NotFound, "عنصر الأجندة غير موجود.");
                if (existing.CaseId != caseId)
                    return Result<bool>.Error(System.Net.HttpStatusCode.BadRequest, "عنصر الأجندة لا يتبع القضية المحددة.");

                if (existing is SessionAgendaItem)
                {
                    existing.Status = AgendaStatus.Cancelled;
                    await SyncSessionTask(existing);
                }
                _context.AgendaItems.Remove(existing);
                await _context.SaveChangesAsync();
                return Result<bool>.Success(data: true);
            }
            catch (Exception)
            {
                return Result<bool>.Error(System.Net.HttpStatusCode.InternalServerError, "An error occurred while deleting the agenda item.");
            }
        }

        public async Task<Result<IEnumerable<AgendaItem>>> GetAgendaItemsByCaseIdAsync(Guid caseId)
        {
            try
            {
                var items = await _context.AgendaItems
                    .Where(a => a.CaseId == caseId)
                    .OrderBy(a => a.Date)
                    .ToListAsync();

                return Result<IEnumerable<AgendaItem>>.Success(items);
            }
            catch (Exception ex)
            {
                return Result<IEnumerable<AgendaItem>>.Error(System.Net.HttpStatusCode.InternalServerError, "An error occurred while fetching agenda items.");
            }
        }

        public async Task<Result<IEnumerable<AgendaItem>>> GetAgendaItemsByLawyerIdAsync(Guid lawyerId)
        {
            try
            {
                var entries = await _context.AgendaItems
                    .AsNoTracking()
                    .Where(a => a.IsActive && a.Case.IsActive && a.Case.LawyerId == lawyerId)
                    .OrderBy(a => a.Date)
                    .Select(a => new { Item = a, a.Case.Title, a.Case.Number })
                    .ToListAsync();

                foreach (var entry in entries)
                {
                    entry.Item.CaseTitle = entry.Title;
                    entry.Item.CaseNumber = entry.Number;
                }

                return Result<IEnumerable<AgendaItem>>.Success(entries.Select(entry => entry.Item));
            }
            catch (Exception ex)
            {
                return Result<IEnumerable<AgendaItem>>.Error(System.Net.HttpStatusCode.InternalServerError, "An error occurred while fetching agenda items.");
            }
        }

        public async Task<Result<IEnumerable<SessionRollDto>>> GetAgendaRollAsync(DateTime? date, Guid? lawyerId)
        {
            try
            {
                var query = _context.AgendaItems
                    .OfType<SessionAgendaItem>()
                    .Include(a => a.Case)
                    .ThenInclude(c => c.Lawyer)
                    .Include(a => a.AssignedLawyer)
                    .Where(a => a.IsActive && a.Case.IsActive && a.Status == AgendaStatus.Scheduled);

                if (date.HasValue)
                {
                    var day = DateOnly.FromDateTime(date.Value);
                    var start = new DateTimeOffset(OfficeDates.UtcStart(day));
                    var end = new DateTimeOffset(OfficeDates.UtcStart(day.AddDays(1)));
                    query = query.Where(a => a.Date >= start && a.Date < end);
                }

                if (lawyerId.HasValue)
                {
                    query = query.Where(a => a.AssignedLawyerId == lawyerId.Value || a.Case.LawyerId == lawyerId.Value);
                }

                var sessions = await query.OrderBy(a => a.Date).ThenBy(a => a.Id).Select(a => new SessionRollDto
                {
                    Id = a.Id,
                    SessionDate = a.Date,
                    CaseNumber = a.Case.Number,
                    CourtName = a.CourtName,
                    PlaintiffName = a.Case.ClientName,
                    DefendantName = a.Case.ApponentName,
                    PreviousDecision = a.PreviousDecision ?? "",
                    AssignedLawyerName = a.AssignedLawyer != null 
                        ? a.AssignedLawyer.FullName 
                        : (a.Case.Lawyer != null && a.Case.Lawyer.ApplicationUser != null 
                            ? a.Case.Lawyer.ApplicationUser.FullName 
                            : "غير محدد")
                }).ToListAsync();

                return Result<IEnumerable<SessionRollDto>>.Success(sessions);
            }
            catch (Exception ex)
            {
                return Result<IEnumerable<SessionRollDto>>.Error(System.Net.HttpStatusCode.InternalServerError, "An error occurred while fetching the agenda roll.");
            }
        }
    }
}
