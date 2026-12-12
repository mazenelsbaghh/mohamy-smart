using System.ComponentModel.DataAnnotations;

namespace Lawyer.Application.Dtos.Contracts;

public record OfficeContractTemplateDto(Guid Id, string Title, string ContractTypeCode, string Clauses);

public record SaveOfficeContractTemplateDto(
    [property: Required, MaxLength(160)] string Title,
    [property: Required, MaxLength(100)] string ContractTypeCode,
    [property: Required, MaxLength(3000)] string Clauses);

public record ReviseLegalContractDto(
    [property: Required, MaxLength(50000)] string Content,
    [property: Required, MaxLength(50000)] string ExpectedContent);
