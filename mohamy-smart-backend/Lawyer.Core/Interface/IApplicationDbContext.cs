using Lawyer.Core.Models;
using Lawyer.Core.Models.Agenda;
using Microsoft.EntityFrameworkCore;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Lawyer.Application.Common.Interface
{
	public interface IApplicationDbContext
	{
		DbSet<ApplicationUser> Users { get; }
		DbSet<AiJob> AiJobs { get; }
		DbSet<AiPointTransaction> AiPointTransactions { get; }
		DbSet<OfficeDigestPreference> OfficeDigestPreferences { get; }
        DbSet<CashCount> CashCounts { get; }
        DbSet<OfficePolicy> OfficePolicies { get; }
        DbSet<Subscription> Subscriptions { get; }
        DbSet<LawyerSubscription> LawyerSubscriptions { get; }
		DbSet<AiStageModelConfig> AiStageModelConfigs { get; }
		DbSet<OpenAiSettings> OpenAiSettings { get; }
		DbSet<AgendaItem> AgendaItems { get; }
		DbSet<FeeInstallment> FeeInstallments { get; }
		DbSet<OfficeCashEntry> OfficeCashEntries { get; }
		DbSet<OriginalDocument> OriginalDocuments { get; }
		DbSet<ClientContact> ClientContacts { get; }
		DbSet<Client> Clients { get; }
		DbSet<LegalContract> LegalContracts { get; }
		DbSet<DocumentHandoff> DocumentHandoffs { get; }
		DbSet<OfficeActivity> OfficeActivities { get; }
		DbSet<LawyerTask> LawyerTasks { get; }
		DbSet<PowerOfAttorney> PowerOfAttorneys { get; }
		DbSet<ClientTransaction> ClientTransactions { get; }
		DbSet<CaseSourceDocument> CaseSourceDocuments { get; }
		DbSet<CaseType> CaseTypes { get; }
        DbSet<Case> Cases { get; }
		DbSet<AppealWorkflow> AppealWorkflows { get; }
		DbSet<AdminComplaintWorkflow> AdminComplaintWorkflows { get; }
		DbSet<RulingAnalysisWorkflow> RulingAnalysisWorkflows { get; }
		DbSet<LegalWarningWorkflow> LegalWarningWorkflows { get; }
		DbSet<ExecRequestWorkflow> ExecRequestWorkflows { get; }
		DbSet<ProcessServerPaper> ProcessServerPapers { get; }
		Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);

	}
}
