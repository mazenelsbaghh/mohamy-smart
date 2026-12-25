using Lawyer.Application.Common.Interface;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Lawyer.Infrastructure.Services
{
	public class FileUploadService : IFileUploadService
	{
		private readonly string _root;
		// Uploads used to live under wwwroot. Files not moved yet are still found there.
		private readonly string? _legacyRoot;

		private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
		{
			".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png", ".webp"
		};

		public FileUploadService(IWebHostEnvironment env, IConfiguration configuration)
		{
			var configured = configuration["Storage:UploadsPath"];
			_root = Path.GetFullPath(string.IsNullOrWhiteSpace(configured)
				? Path.Combine(env.ContentRootPath, "App_Data", "uploads")
				: configured);
			_legacyRoot = string.IsNullOrEmpty(env.WebRootPath) ? null : Path.GetFullPath(Path.Combine(env.WebRootPath, "uploads"));
		}

		public string? FindStoredFile(string? storedPath)
		{
			const string prefix = "/uploads/";
			if (storedPath is null || !storedPath.StartsWith(prefix, StringComparison.Ordinal)) return null;

			foreach (var root in new[] { _root, _legacyRoot })
			{
				if (root is null) continue;
				var path = Path.GetFullPath(Path.Combine(root, storedPath[prefix.Length..]));
				if (path.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal) && File.Exists(path)) return path;
			}
			return null;
		}

		private static string SanitizeFileName(string rawFileName)
		{
			return Path.GetFileName(rawFileName) ?? "unknown";
		}

		private static void ValidateFileExtension(string fileName)
		{
			var ext = Path.GetExtension(fileName);
			if (string.IsNullOrEmpty(ext) || !AllowedExtensions.Contains(ext))
				throw new ArgumentException($"نوع الملف '{ext}' غير مسموح به. الأنواع المسموحة: {string.Join(", ", AllowedExtensions)}");
		}

		public async Task<string> UploadClientFileAsync(IFormFile file, string clientId)
		{
			if (file == null || file.Length == 0)
				throw new ArgumentException("الملف غير صالح.");

			if (string.IsNullOrEmpty(clientId))
				throw new ArgumentException("معرف العميل مطلوب.");

			ValidateFileExtension(file.FileName);

			var uploadsFolder = Path.Combine(_root, "clients", clientId);
			Directory.CreateDirectory(uploadsFolder);

			var safeFileName = SanitizeFileName(file.FileName);
			var fileName = $"{Guid.NewGuid()}_{safeFileName}";
			var fullPath = Path.Combine(uploadsFolder, fileName);

			using (var stream = new FileStream(fullPath, FileMode.Create))
			{
				await file.CopyToAsync(stream);
			}

			return $"/uploads/clients/{clientId}/{fileName}";
		}

		public async Task<string> UploadGeneralFileAsync(IFormFile file, string folderName)
		{
			if (file == null || file.Length == 0)
				throw new ArgumentException("الملف غير صالح.");

			if (string.IsNullOrEmpty(folderName))
				throw new ArgumentException("اسم المجلد مطلوب.");

			ValidateFileExtension(file.FileName);

			var uploadsFolder = Path.Combine(_root, folderName);
			Directory.CreateDirectory(uploadsFolder);

			var safeFileName = SanitizeFileName(file.FileName);
			var fileName = $"{Guid.NewGuid()}_{safeFileName}";
			var fullPath = Path.Combine(uploadsFolder, fileName);

			using (var stream = new FileStream(fullPath, FileMode.Create))
			{
				await file.CopyToAsync(stream);
			}

			return $"/uploads/{folderName}/{fileName}";
		}
	}
}
