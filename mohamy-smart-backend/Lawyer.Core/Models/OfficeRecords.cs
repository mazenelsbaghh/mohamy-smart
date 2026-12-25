using System.ComponentModel.DataAnnotations;
using Lawyer.Core.Enum;
using Microsoft.EntityFrameworkCore;

namespace Lawyer.Core.Models;

[Index(nameof(ClientId), nameof(Due))]
[Index(nameof(AgreementId))]
public class FeeInstallment : BaseEntity<Guid>
{
    public Guid AgreementId { get; set; }
    public Guid ClientId { get; set; }
    public Client Client { get; set; } = null!;
    public Guid? CaseId { get; set; }
    [MaxLength(160)] public string Title { get; set; } = "";
    public DateOnly Due { get; set; }
    [Precision(18, 2)] public decimal Amount { get; set; }
    [Precision(18, 2)] public decimal Paid { get; set; }
}

[Index(nameof(LawyerId), nameof(Day))]
public class OfficeCashEntry : BaseEntity<Guid>
{
    public Guid LawyerId { get; set; }
    public DateOnly Day { get; set; }
    [System.ComponentModel.DataAnnotations.MaxLength(12)] public string Channel { get; set; } = "Cash";
        [System.ComponentModel.DataAnnotations.MaxLength(240)] public string? VoidReason { get; set; }
        public Guid? CaseId { get; set; }
        public TransactionType Type { get; set; }
    [Precision(18, 2)] public decimal Amount { get; set; }
    [MaxLength(240)] public string Description { get; set; } = "";
}

[Index(nameof(ClientId), nameof(Received))]
public class OriginalDocument : BaseEntity<Guid>
{
    public Guid? CaseId { get; set; }
    public Guid ClientId { get; set; }
    public Client Client { get; set; } = null!;
    [MaxLength(160)] public string Title { get; set; } = "";
    [MaxLength(160)] public string Location { get; set; } = "";
    [MaxLength(160)] public string FromName { get; set; } = "";
    public DateOnly Received { get; set; }
    public DateOnly? Due { get; set; }
    public DateOnly? Returned { get; set; }
    [MaxLength(160)] public string? Recipient { get; set; }
}

[Index(nameof(ClientId), nameof(Day))]
public class ClientContact : BaseEntity<Guid>
{
    public Guid ClientId { get; set; }
    public Client Client { get; set; } = null!;
    public Guid? CaseId { get; set; }
    [MaxLength(24)] public string Channel { get; set; } = "";
    [MaxLength(1000)] public string Summary { get; set; } = "";
    public DateOnly Day { get; set; }
    public Guid? TaskId { get; set; }
}

public class OfficePolicy
{
    [Key, System.ComponentModel.DataAnnotations.Schema.DatabaseGenerated(System.ComponentModel.DataAnnotations.Schema.DatabaseGeneratedOption.None)]
    public int Id { get; set; } = 1;
    public bool RequireSubscription { get; set; }
    [Timestamp] public byte[] Version { get; set; } = [];
}

[Index(nameof(LawyerId), nameof(Day), IsUnique = true)]
public class CashCount : BaseEntity<Guid>
{
    public Guid LawyerId { get; set; }
    public DateOnly Day { get; set; }
    [Precision(18, 2)] public decimal Expected { get; set; }
    [Precision(18, 2)] public decimal Actual { get; set; }
    [MaxLength(240)] public string Notes { get; set; } = "";
}

public class OfficeDigestPreference
{
    [Key] public Guid LawyerId { get; set; }
    public bool Enabled { get; set; }
    public DateOnly? LastDay { get; set; }
    [Timestamp] public byte[] Version { get; set; } = [];
}
