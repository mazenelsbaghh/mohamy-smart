using Lawyer.Application.Dtos.Documents;
using Lawyer.Core.Common;
using Lawyer.Core.Exceptions;
using Lawyer.Core.Models;
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace Lawyer.Application.IServices
{
    public interface IDocumentWorkspaceService
    {
        Task<CaseSourceDocument?> GetDocumentAsync(Guid lawyerId, Guid id, CancellationToken cancellationToken);
        Task<Result<Guid>> AttachFileAsync(Guid lawyerId, Guid caseId, string fileName, byte[] content, CancellationToken cancellationToken);
        Task<Result<PagedResponse<DocumentRecordDto>>> GetDocumentsAsync(Guid lawyerId, Guid? caseId, string state, int pageNumber, int pageSize, CancellationToken cancellationToken, string? search = null);
    }
}
