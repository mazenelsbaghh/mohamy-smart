using Lawyer.Application.DTOs.Client;
using Lawyer.Application.Common.Interface;
using Lawyer.Application.IServices;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Lawyer.Core.Models;
using Microsoft.EntityFrameworkCore;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace Lawyer.Application.Services
{
    public class DocumentHandoffService : IDocumentHandoffService
    {
        private readonly IUnitOfWork _unitOfWork;

        private readonly IFileUploadService _fileUploadService;

        public DocumentHandoffService(IUnitOfWork unitOfWork, IFileUploadService fileUploadService)
        {
            _unitOfWork = unitOfWork;
            _fileUploadService = fileUploadService;
        }

        private static string? ReceiptUrl(Guid id, string? storedPath) =>
            string.IsNullOrEmpty(storedPath) ? null : $"/api/v1/document-receipts/{id}/download";

        public async Task<Result<IEnumerable<DocumentHandoffDto>>> GetByClientAsync(Guid clientId)
        {
            try
            {
                var items = await _unitOfWork.Repository<DocumentHandoff>()
                    .AsQueryable()
                    .Where(d => d.ClientId == clientId)
                    .OrderByDescending(d => d.DeliveryDate)
                    .Select(d => new DocumentHandoffDto
                    {
                        Id = d.Id,
                        ClientId = d.ClientId,
                        DocumentName = d.DocumentName,
                        DeliveryDate = d.DeliveryDate,
                        ReceiptFilePath = ReceiptUrl(d.Id, d.ReceiptFilePath),
                        CreatedAt = d.Created
                    })
                    .ToListAsync();

                return Result<IEnumerable<DocumentHandoffDto>>.Success(items);
            }
            catch (Exception ex)
            {
                return Result<IEnumerable<DocumentHandoffDto>>.Error(
                    System.Net.HttpStatusCode.InternalServerError,
                    "An error occurred while fetching document handoffs.");
            }
        }

        public async Task<Result<DocumentHandoffDto>> CreateAsync(CreateDocumentHandoffDto dto, CancellationToken cancellationToken = default)
        {
            try
            {
                string? receiptPath = null;

                if (dto.ReceiptFile != null && dto.ReceiptFile.Length > 0)
                {
                    var allowedExtensions = new[] { ".pdf", ".jpg", ".jpeg", ".png", ".webp" };
                    var ext = Path.GetExtension(dto.ReceiptFile.FileName).ToLowerInvariant();
                    if (string.IsNullOrEmpty(ext) || !allowedExtensions.Contains(ext))
                        return Result<DocumentHandoffDto>.Error(System.Net.HttpStatusCode.BadRequest, $"File type '{ext}' is not allowed. Allowed types: {string.Join(", ", allowedExtensions)}");

                    receiptPath = await _fileUploadService.UploadGeneralFileAsync(dto.ReceiptFile, "receipts");
                }

                var entity = new DocumentHandoff
                {
                    ClientId = dto.ClientId,
                    DocumentName = dto.DocumentName,
                    DeliveryDate = dto.DeliveryDate,
                    ReceiptFilePath = receiptPath
                };

                await _unitOfWork.Repository<DocumentHandoff>().AddAsync(entity);
                await _unitOfWork.SaveChangesAsync(cancellationToken);

                return Result<DocumentHandoffDto>.Success(new DocumentHandoffDto
                {
                    Id = entity.Id,
                    ClientId = entity.ClientId,
                    DocumentName = entity.DocumentName,
                    DeliveryDate = entity.DeliveryDate,
                    ReceiptFilePath = ReceiptUrl(entity.Id, entity.ReceiptFilePath),
                    CreatedAt = entity.Created
                });
            }
            catch (Exception ex)
            {
                return Result<DocumentHandoffDto>.Error(
                    System.Net.HttpStatusCode.InternalServerError,
                    "An error occurred while creating the document handoff.");
            }
        }
    }
}
