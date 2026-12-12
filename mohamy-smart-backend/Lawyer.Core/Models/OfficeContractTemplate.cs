namespace Lawyer.Core.Models;

public class OfficeContractTemplate
{
    public Guid Id { get; set; }
    public Guid LawyerId { get; set; }
    public Lawyer Lawyer { get; set; } = null!;
    public string Title { get; set; } = string.Empty;
    public string ContractTypeCode { get; set; } = string.Empty;
    public string Clauses { get; set; } = string.Empty;
}
