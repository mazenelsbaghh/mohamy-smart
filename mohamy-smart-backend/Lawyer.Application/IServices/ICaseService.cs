using Lawyer.Application.Dtos.Case;
using Lawyer.Application.Dtos.Documents;
using Lawyer.Application.Dtos.InternalRegulations;
using Lawyer.Application.Dtos.LawyerReport;
using Lawyer.Core.Common;
using Lawyer.Core.Exceptions;
using System;
using System.Threading.Tasks;


namespace Lawyer.Application.IServices
{
	public interface ICaseService
	{
		Task<Result<CaseDto>> CreateCaseAsync(CreateCaseDto dto, Guid lawyerId, CancellationToken cancellationToken);
		Task<Result<CaseDto>> GetByIdAsync(Guid id, Guid lawyerId, bool isLawyer, CancellationToken cancellationToken);
		Task<Result<PagedResponse<CaseDto>>> GetAllAsync(
			int pageNumber,
			int pageSize,
			Guid? lawyerId,
			bool? isActive,
			string? searchQuery,
			CancellationToken cancellationToken, Lawyer.Core.Enum.CaseStatus? status = null);
		Task<Result<bool>> AppendFactsAsync(Guid id, string facts, Guid lawyerId, CancellationToken cancellationToken, IReadOnlyList<ReviewedDocumentDto>? documents = null);
		Task<Result<bool>> ReplaceFactsAsync(Guid id, ReplaceCaseFactsDto model, Guid lawyerId, CancellationToken cancellationToken);
		Task<Result<CaseDto>> UpdateCaseAsync(Guid id, UpdateCaseDto dto, Guid lawyerId, bool isLawyer, CancellationToken cancellationToken);
		Task<Result<CaseDetailsUpdateResult>> UpdateDetailsAsync(Guid id, UpdateCaseDetailsDto dto, Guid lawyerId, CancellationToken cancellationToken);
		Task<Result<CaseDto>> UpdateCaseInternalRegulationsAsync(Guid id, UpdateCaseInternalRegulationsDto dto, Guid lawyerId, bool isLawyer, CancellationToken cancellationToken);
		Task<Result<bool>> LinkInternalRegulationAsync(Guid caseId, Guid regulationId, Guid lawyerId, CancellationToken cancellationToken);
		Task<Result<CaseDto>> SetArchiveStatusAsync(Guid id, bool isArchived, Guid lawyerId, bool isLawyer, CancellationToken cancellationToken);
		Task<Result<bool>> DeleteCaseAsync(Guid id, Guid lawyerId, bool isLawyer, CancellationToken cancellationToken);
		Task<Result<LawyerDashboardReportDto>> GetLawyerDashboardReportAsync(Guid lawyerId, CancellationToken cancellationToken);
    }
}
