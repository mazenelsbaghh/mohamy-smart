using System.ComponentModel.DataAnnotations;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Core.Models;

// One stream per payment or subscription. A later renewal starts a new stream.
[Index(nameof(SourceId), nameof(Reason), nameof(Revision), IsUnique = true)]
public sealed class AdminFollowUpEvent
{
    public Guid Id { get; set; }
    public Guid SourceId { get; set; }
    [MaxLength(16)] public string Reason { get; set; } = "";
    public Guid AdminId { get; set; }
    public int Revision { get; set; }
    public bool Done { get; set; }
    public DateTimeOffset ChangedAt { get; set; }
}
