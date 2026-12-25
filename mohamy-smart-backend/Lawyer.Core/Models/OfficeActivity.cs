using System.ComponentModel.DataAnnotations;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Core.Models;

// Only a reference and a short label. Never copy document text, notes or identity numbers.
[Index(nameof(ActorId), nameof(OccurredAt))]
public class OfficeActivity
{
    public Guid Id { get; set; }
    public Guid ActorId { get; set; }
    public DateTimeOffset OccurredAt { get; set; }
    public Guid RecordId { get; set; }
    [MaxLength(32)] public string Resource { get; set; } = "";
    [MaxLength(32)] public string Operation { get; set; } = "";
    [MaxLength(180)] public string Label { get; set; } = "";
}
