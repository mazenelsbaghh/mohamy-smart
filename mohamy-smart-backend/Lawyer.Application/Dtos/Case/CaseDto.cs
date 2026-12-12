using Lawyer.Core.Enum;
using Lawyer.Application.Dtos.Documents;
using Lawyer.Application.Dtos.InternalRegulations;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Lawyer.Application.Dtos.Case
{
	public class CreateCaseDto
	{
		public string Title { get; set; } = string.Empty;
		public string Number { get; set; } = string.Empty;
		/// <summary>All selected type IDs. First element used as primary FK (CaseTypeId).</summary>
		public List<int> CaseTypeIds { get; set; } = new();
		public string Court { get; set; } = string.Empty;
		public string ClientName { get; set; } = string.Empty;
		public string? ApponentName { get; set; }
		public string DefendingParty { get; set; } = "client";
		public string Description { get; set; } = string.Empty;
		public string Facts { get; set; } = string.Empty;           // وقائع القضية
		public string LegalClaims { get; set; } = string.Empty;     // الطلبات القانونية
		public List<ReviewedDocumentDto>? SourceDocuments { get; set; }
		public bool IsExistedClient { get; set; }
		public Guid? ClientId { get; set; }
		public Guid? PowerOfAttorneyId { get; set; }
		public List<Guid> InternalRegulationIds { get; set; } = new();
	}


	public class UpdateCaseDto
	{
		public string Title { get; set; } = string.Empty;
		public string Number { get; set; } = string.Empty;
		public List<int> CaseTypeIds { get; set; } = new();
		public CaseStatus Status { get; set; }
		public string Court { get; set; } = string.Empty;
		public string ClientName { get; set; } = string.Empty;
		public string? ApponentName { get; set; }
		public string Description { get; set; } = string.Empty;
		public string Facts { get; set; } = string.Empty;           // وقائع القضية
		public string LegalClaims { get; set; } = string.Empty;     // الطلبات القانونية
		public Guid? PowerOfAttorneyId { get; set; }
		public List<Guid>? InternalRegulationIds { get; set; }
		public DateTime? CreationDate { get; set; }
	}

	public record UpdateCaseDetailsDto(
		string Number, List<int> CaseTypeIds, string Court, string ClientName, string ApponentName, DateTime? CreationDate);

	public record CaseDetailsUpdateResult(
		Guid Id, string Number, List<int> CaseTypeIds, List<string> CaseTypeNames,
		string Court, string ClientName, string ApponentName, DateTime CreationDate);

	public class CaseDto
	{
		public Guid Id { get; set; }
		public string Title { get; set; } = string.Empty;
		public string Number { get; set; } = string.Empty;
		public int CaseTypeId { get; set; }
		public string CaseTypeName { get; set; } = string.Empty;
		public List<int> CaseTypeIds { get; set; } = new();
		public List<string> CaseTypeNames { get; set; } = new();
		public string Court { get; set; } = string.Empty;
		public string ClientName { get; set; } = string.Empty;
		public string? ApponentName { get; set; }
		public string DefendingParty { get; set; } = "client";
		public string Description { get; set; } = string.Empty;
		public string Facts { get; set; } = string.Empty;
		public string LegalClaims { get; set; } = string.Empty;
		public CaseStatus Status { get; set; }
		public Guid? ClientId { get; set; }
		public Guid? PowerOfAttorneyId { get; set; }
		public List<InternalRegulationSummaryDto> InternalRegulations { get; set; } = new();
		public bool IsActive { get; set; }
		public DateTime CreationDate { get; set; }
	}

	public record AppendCaseFactsDto(string Facts, IReadOnlyList<ReviewedDocumentDto>? SourceDocuments = null);
	public record ReplaceCaseFactsDto(string Facts, string ExpectedFacts);

	public class CaseFactsDto
		{
		public Guid CaseId { get; set; }
		public string Facts { get; set; } = string.Empty;
    }


}
