using System;

namespace Lawyer.Core.Models
{
	public class LawyerTask : BaseEntity<Guid>
    {
        public bool IsDeadline { get; set; }
        public DateTimeOffset? CompletedAt { get; set; }
        public Guid? SourceAgendaId { get; set; }
        public Guid? ClientId { get; set; }
        public Guid? CaseId { get; set; }
		public string Title { get; set; } = string.Empty;
		public DateTime Date { get; set; }
		public TimeSpan? Time { get; set; }
		public string? Notes { get; set; }

		public Guid LawyerId { get; set; }
		public Lawyer Lawyer { get; set; } = null!;
	}
}
