using System;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Lawyer.Core.Models;
using Lawyer.Core.Models.Agenda;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Lawyer.Infrastructure.Persistence
{
    public class AuditInterceptor : SaveChangesInterceptor
    {
        private readonly IHttpContextAccessor _httpContextAccessor;

        public AuditInterceptor(IHttpContextAccessor httpContextAccessor)
        {
            _httpContextAccessor = httpContextAccessor;
        }

        public override InterceptionResult<int> SavingChanges(
            DbContextEventData eventData,
            InterceptionResult<int> result)
        {
            PopulateAuditFields(eventData);
            return base.SavingChanges(eventData, result);
        }

        public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            PopulateAuditFields(eventData);
            return base.SavingChangesAsync(eventData, result, cancellationToken);
        }

        private void PopulateAuditFields(DbContextEventData eventData)
        {
            var userId = GetCurrentUserGuid();

            if (eventData.Context is not { } db) return;
            var recordActivity = userId.HasValue && userId != Guid.Empty &&
                _httpContextAccessor.HttpContext?.User.IsInRole("Lawyer") == true;

            foreach (var entry in db.ChangeTracker.Entries().ToArray())
            {
                if (recordActivity && entry.State is EntityState.Added or EntityState.Modified or EntityState.Deleted)
                    RecordActivity(db, entry, userId!.Value);

                if (entry.Entity is BaseEntity<Guid> baseEntity)
                {
                    switch (entry.State)
                    {
                        case EntityState.Added:
                            if (baseEntity.Created == default)
                                baseEntity.Created = DateTime.UtcNow;
                            if (userId.HasValue && baseEntity.CreatedBy == Guid.Empty)
                                baseEntity.CreatedBy = userId.Value;
                            break;
                        case EntityState.Modified:
                            if (userId.HasValue)
                            {
                                baseEntity.UpdatedBy = userId.Value;
                                baseEntity.Updated = DateTime.UtcNow;
                            }
                            break;
                    }
                }
            }
        }

        // Save the event in the same transaction as the change. Reads are scoped to the actor.
        private static void RecordActivity(DbContext db, EntityEntry entry, Guid actor)
        {
            var (id, resource, label) = entry.Entity switch
            {
                FeeInstallment i when entry.State == EntityState.Added && i.Id == i.AgreementId => (i.Id, "اتفاق أتعاب", i.Title),
                CashCount e => (e.Id, "جرد الخزينة", e.Day.ToString("yyyy-MM-dd")),
                OfficeCashEntry e => (e.Id, "حركة خزينة", e.Type == Core.Enum.TransactionType.Income ? "إيراد" : "مصروف"),
                OriginalDocument d => (d.Id, "أصل مستند", d.Title),
                ClientContact c => (c.Id, "تواصل", c.Channel),
                LawyerTask t => (t.Id, "مهمة", t.Title),
                AgendaItem a => (a.Id, "موعد", a.Title),
                Case c => (c.Id, "قضية", c.Number),
                Client c => (c.Id, "موكل", c.ClientName),
                LegalContract c => (c.Id, "عقد", c.ContractTypeName),
                PowerOfAttorney p => (p.Id, "توكيل", p.Title),
                ProcessServerPaper p => (p.Id, "ورقة محضرين", p.TargetName),
                DocumentHandoff h => (h.Id, "تسليم مستند", h.DocumentName),
                ClientTransaction t => (t.Id, "حركة مالية", t.Type == Core.Enum.TransactionType.Income ? "إيراد" : "مصروف"),
                CaseSourceDocument d => (d.Id, "مستند", d.Title),
                _ => (Guid.Empty, "", "")
            };
            if (id == Guid.Empty) return;

            bool Changed(string name) => entry.Property(name).IsModified &&
                !Equals(entry.Property(name).OriginalValue, entry.Property(name).CurrentValue);
            var action = entry.State switch
            {
                EntityState.Added => "إضافة",
                EntityState.Deleted => "حذف",
                _ => entry.Entity switch
                {
                    BaseEntity<Guid> { IsActive: false } when Changed("IsActive") => "أرشفة",
                    OriginalDocument d when Changed(nameof(d.Returned)) => "رد الأصل",
                    LawyerTask t when Changed(nameof(t.CompletedAt)) => t.CompletedAt.HasValue ? "إنجاز" : "إعادة فتح",
                    LawyerTask t when Changed(nameof(t.Date)) => "تغيير الموعد",
                    PowerOfAttorney p when Changed(nameof(p.IsCanceled)) && p.IsCanceled => "إلغاء",
                    PowerOfAttorney p when Changed(nameof(p.ReminderEndDate)) => "تعديل التذكير",
                    ProcessServerPaper p when Changed(nameof(p.FollowUpDate)) => "تعديل التذكير",
                    _ => "تعديل"
                }
            };
            // A retried SaveChanges may still have the first attempted event tracked.
            if (db.Set<OfficeActivity>().Local.Any(e => e.RecordId == id && e.Resource == resource &&
                db.Entry(e).State == EntityState.Added)) return;
            label ??= "";
            db.Set<OfficeActivity>().Add(new OfficeActivity
            {
                ActorId = actor, RecordId = id, Resource = resource, Operation = action,
                Label = label.Length <= 180 ? label : label[..179] + "…", OccurredAt = DateTimeOffset.UtcNow
            });
        }

        private Guid? GetCurrentUserGuid()
        {
            var user = _httpContextAccessor.HttpContext?.User;
            if (user == null) return null;

            var userIdClaim = user.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            return Guid.TryParse(userIdClaim, out var guid) ? guid : null;
        }
    }
}
