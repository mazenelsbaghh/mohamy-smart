using Lawyer.Core.Enum;
using System;

namespace Lawyer.Core.Models
{
    public class ClientTransaction : BaseEntity<Guid>
    {
        [System.ComponentModel.DataAnnotations.MaxLength(12)] public string Channel { get; set; } = "Cash";
        [System.ComponentModel.DataAnnotations.MaxLength(240)] public string? VoidReason { get; set; }
        public Guid? CaseId { get; set; }
        [System.ComponentModel.DataAnnotations.MaxLength(12)] public string Category { get; set; } = "General";
        public Guid? RefundId { get; set; }
        public Guid? FeeInstallmentId { get; set; }
        public Guid ClientId { get; set; }
        public Client Client { get; set; } = null!;

        public TransactionType Type { get; set; }
        public decimal Amount { get; set; }
        public string Description { get; set; } = string.Empty;
        public DateTime TransactionDate { get; set; }
    }
}
