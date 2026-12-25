using Hangfire;
using Lawyer.Application.Dtos.AiPoints;
using Lawyer.Application.Dtos.Case;
using Lawyer.Application.Common;
using System.Linq;
using Lawyer.Application.IServices;
using Lawyer.Application.IServices.AI;
using Lawyer.Core.Common;
using Lawyer.Core.Enum;
using Lawyer.Core.Exceptions;
using Lawyer.Core.IRepositories;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using PDFtoImage;
using SkiaSharp;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Tesseract;


namespace Lawyer.Application.Services
{
	// Shared by the controller and the service. Override with Ocr:MaxPages, Ocr:MaxFiles and Ocr:MaxFileMegabytes.
	public sealed record OcrLimits(int MaxPages, int MaxFiles, int MaxFileMegabytes)
	{
		public static OcrLimits From(IConfiguration config) => new(
			Positive(config, "Ocr:MaxPages", 100), Positive(config, "Ocr:MaxFiles", 50), Positive(config, "Ocr:MaxFileMegabytes", 50));

		private static int Positive(IConfiguration config, string key, int fallback) =>
			int.TryParse(config[key], out var value) && value > 0 ? value : fallback;

		public long MaxFileBytes => MaxFileMegabytes * 1024L * 1024;
		public string FilesMessage => $"عدد الملفات أكبر من المسموح. الحد الأقصى {MaxFiles} ملفًا في الطلب الواحد.";
		public string FileSizeMessage => $"حجم الملف كبير جداً. الحد الأقصى {MaxFileMegabytes} ميجابايت لكل ملف.";
		public string PagesMessage => $"عدد الصفحات أكبر من المسموح. الحد الأقصى {MaxPages} صفحة في الطلب الواحد لكل الملفات معًا.";
	}

	public class CaseOcrService : ICaseOcrService, IDisposable
	{
		private TesseractEngine? _sharedTesseractEngine;
		private readonly ILogger<CaseOcrService> _logger;
		private readonly IAIProviderFactory _aiProviderFactory;
		private readonly IHttpClientFactory _httpClientFactory;
		private readonly string _contentRootPath; 
		private readonly IUnitOfWork _unitOfWork;
        private readonly string? _googleVisionApiKey;
        private readonly bool _enableTesseractFallback;
        private readonly IAiUsageTrackingService _trackingService;
        private readonly IAiPointAccountingService _pointAccounting;
        private readonly PromptTemplateCache _promptCache;
        private readonly IVirusScannerService? _virusScanner;


        // Upload constraints (defense in depth alongside controller-level checks)
        private readonly OcrLimits _limits;
        private static readonly HashSet<string> AllowedContentTypes = new(StringComparer.OrdinalIgnoreCase)
        {
            "image/jpeg",
            "image/png",
            "image/webp",
            "application/pdf"
        };


        public CaseOcrService(
			ILogger<CaseOcrService> logger,
			IAIProviderFactory aiProviderFactory,
			IHttpClientFactory httpClientFactory,
			IConfiguration config,
			IUnitOfWork unitOfWork,
			IAiUsageTrackingService trackingService,
			IAiPointAccountingService pointAccounting,
			PromptTemplateCache promptCache,
			IVirusScannerService? virusScanner = null)
		{
			_logger = logger;
			_aiProviderFactory = aiProviderFactory;
			_httpClientFactory = httpClientFactory;
			_trackingService = trackingService;
			_pointAccounting = pointAccounting;
			_virusScanner = virusScanner;

			 _contentRootPath = config.GetValue<string>(WebHostDefaults.ContentRootKey)
									?? Directory.GetCurrentDirectory(); _unitOfWork = unitOfWork;
            _googleVisionApiKey = config["GoogleVision:ApiKey"];
            _enableTesseractFallback = config.GetValue<bool>("GoogleVision:EnableTesseractFallback", false);
			_promptCache = promptCache;
			_limits = OcrLimits.From(config);
        }

		public async Task<Result<List<string>>> ExtractTextFromImagesAsync(
			List<IFormFile> images,
			string? userId,
			CancellationToken cancellationToken,
			bool requireGoogleVision = false)
		{
			if (images == null || images.Count == 0)
				return ApiExceptionResponse.BadRequest<List<string>>("يجب رفع صورة واحدة على الأقل.");

			if (images.Count > _limits.MaxFiles)
				return ApiExceptionResponse.BadRequest<List<string>>(_limits.FilesMessage);

			if (requireGoogleVision && string.IsNullOrWhiteSpace(_googleVisionApiKey))
				return ApiExceptionResponse.ServerError<List<string>>("خدمة Google Vision غير مفعلة على الخادم.");

			var chargeLawyerId = await ResolveLawyerProfileIdAsync(userId, cancellationToken);
			if (!chargeLawyerId.HasValue)
			{
				_logger.LogWarning("OCR extraction rejected because lawyer profile could not be resolved. UserId={UserId}", RedactForLog(userId ?? string.Empty));
				return ApiExceptionResponse.Unauthorized<List<string>>("تعذر تحديد حساب المحامي لاستخدام OCR.");
			}

			var ocrCost = _pointAccounting.ResolvePointCost(AiStepType.Ocr);
			var balanceResult = await _pointAccounting.GetCurrentBalanceAsync(chargeLawyerId.Value, cancellationToken);
			if (!balanceResult.Succeeded || balanceResult.Data == null)
			{
				return Result<List<string>>.Error(balanceResult.StatusCode, balanceResult.Message);
			}

			if (ocrCost > 0 && balanceResult.Data.Available < ocrCost)
			{
				return Result<List<string>>.Error(
					HttpStatusCode.PaymentRequired,
					"رصيد النقاط غير كافٍ لاستخراج النص من المستندات.");
			}

			var extractedTexts = new List<string>();
			var pageTotal = 0;

			// Check every file first, so a rejected request costs no OCR calls.
			foreach (var file in images)
			{
				if (file == null || file.Length == 0)
					return ApiExceptionResponse.BadRequest<List<string>>("أحد الملفات المرفوعة فارغ.");

				if (file.Length > _limits.MaxFileBytes)
					return ApiExceptionResponse.BadRequest<List<string>>(_limits.FileSizeMessage);

				if (string.IsNullOrWhiteSpace(file.ContentType) || !AllowedContentTypes.Contains(file.ContentType))
					return ApiExceptionResponse.BadRequest<List<string>>("نوع الملف غير مدعوم. الأنواع المسموحة: JPEG, PNG, WebP, PDF.");

				var isPdf = string.Equals(file.ContentType, "application/pdf", StringComparison.OrdinalIgnoreCase);
				var isImage = file.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase);

				if (!isPdf && !isImage)
					return ApiExceptionResponse.BadRequest<List<string>>("OCR يدعم ملفات الصور و PDF فقط.");

				if (_virusScanner != null)
				{
					var safe = await _virusScanner.IsSafeAsync(file, cancellationToken);
					if (!safe)
						return ApiExceptionResponse.BadRequest<List<string>>("الملف يحتوي على محتوى ضار");
				}

				try
				{
					pageTotal += isPdf ? CountPdfPages(file) : 1;
				}
				catch (Exception ex)
				{
					_logger.LogWarning("PDF could not be read for OCR ({ErrorType}). File={File}", ex.GetType().Name, RedactForLog(file.FileName));
					return ApiExceptionResponse.BadRequest<List<string>>("تعذرت قراءة ملف PDF. تأكد أنه سليم وغير محمي بكلمة مرور.");
				}
				if (pageTotal > _limits.MaxPages)
					return ApiExceptionResponse.BadRequest<List<string>>(_limits.PagesMessage);
			}

			foreach (var file in images)
			{
				try
				{
					if (string.Equals(file.ContentType, "application/pdf", StringComparison.OrdinalIgnoreCase))
					{
						await using var stream = file.OpenReadStream();
						// One rendered page is held in memory at a time.
						foreach (var pageBytes in RenderPdfPages(stream))
						{
							cancellationToken.ThrowIfCancellationRequested();
							extractedTexts.Add((await ExtractBestTextAsync(pageBytes, userId, cancellationToken, requireGoogleVision)).Trim());
						}
					}
					else
					{
						await using var stream = file.OpenReadStream();
						var imageBytes = await ToByteArrayAsync(stream, cancellationToken);
						var text = await ExtractBestTextAsync(imageBytes, userId, cancellationToken, requireGoogleVision);
						extractedTexts.Add(text?.Trim() ?? "");
					}
				}
				catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
				{
					throw;
				}
				catch (FileNotFoundException ex)
				{
					_logger.LogError(ex, "OCR language data is missing");
					return ApiExceptionResponse.ServerError<List<string>>("ملفات OCR غير مكتملة على الخادم.");
				}
				catch (InvalidOperationException ex) when (ex.Message.Contains("Google Vision OCR", StringComparison.OrdinalIgnoreCase))
				{
					_logger.LogWarning(ex, "Google Vision OCR failed for file {FileName}", RedactForLog(file.FileName));
					return ApiExceptionResponse.ServerError<List<string>>("تعذر استخراج النص بدقة عبر Google Vision.");
				}
				catch (Exception ex)
				{
					_logger.LogError(ex, "OCR extraction failed for file {FileName}", RedactForLog(file.FileName));
					return ApiExceptionResponse.ServerError<List<string>>("فشل استخراج النص من الملف.");
				}
			}

			// A blank page keeps its place as an empty entry, so page numbers still match the document.
			var blankPages = extractedTexts.Select((text, index) => (text, page: index + 1))
				.Where(item => string.IsNullOrWhiteSpace(item.text)).Select(item => item.page).ToArray();
			_logger.LogInformation("OCR extraction complete for {Count} pages, {Blank} blank", extractedTexts.Count, blankPages.Length);
			if (blankPages.Length == extractedTexts.Count)
				return Result<List<string>>.Error(HttpStatusCode.UnprocessableEntity, "لم نجد نصًا في أي صفحة. تأكد من وضوح المستند ثم أعد المحاولة.");

			var chargeResult = await ChargeOcrExtractionPointAsync(chargeLawyerId.Value, ocrCost, cancellationToken);
			if (!chargeResult.Succeeded)
			{
				return Result<List<string>>.Error(chargeResult.StatusCode, chargeResult.Message);
			}

			return Result<List<string>>.Success(extractedTexts, "Text extracted successfully",
				blankPages.Length == 0 ? null : new Dictionary<string, object> { ["blankPages"] = blankPages });
		}

		private async Task<string> ExtractBestTextAsync(byte[] imageBytes, string? userId, CancellationToken cancellationToken, bool requireGoogleVision)
		{
			var optimizedBytes = OptimizeImageForOcr(imageBytes);
			var (read, googleVisionText) = await ExtractTextWithGoogleVisionAsync(optimizedBytes, userId, cancellationToken);
			if (!string.IsNullOrWhiteSpace(googleVisionText))
			{
				_logger.LogInformation("✔ Successfully extracted text using Google Vision API.");
				return googleVisionText;
			}

			// The page was read and holds no text. That is not a failure.
			if (read && (requireGoogleVision || !_enableTesseractFallback))
				return string.Empty;

			if (requireGoogleVision)
				throw new InvalidOperationException("Google Vision OCR failed to extract text.");

			if (!_enableTesseractFallback)
			{
				_logger.LogWarning("Google Vision API failed, and Tesseract fallback is disabled.");
				throw new Exception("Google Vision OCR didn't extract any text and fallback is disabled.");
			}

			await using var memoryStream = new MemoryStream(imageBytes);
			return await OcrHelper.ExtractTextAsync(GetOrCreateTesseractEngine(), memoryStream, cancellationToken);
		}

		private TesseractEngine GetOrCreateTesseractEngine()
		{
			if (_sharedTesseractEngine == null)
			{
				var tessDataPath = Path.Combine(Directory.GetCurrentDirectory(), "tessdata");
				var langFile = Path.Combine(tessDataPath, "ara.traineddata");
				if (!File.Exists(langFile))
					throw new FileNotFoundException($"ملف اللغة 'ara.traineddata' غير موجود في المسار: {tessDataPath}");

				Environment.SetEnvironmentVariable("TESSDATA_PREFIX", tessDataPath);

				_sharedTesseractEngine = new TesseractEngine(tessDataPath, "ara+eng", EngineMode.LstmOnly);
				_sharedTesseractEngine.DefaultPageSegMode = PageSegMode.Auto;
				_sharedTesseractEngine.SetVariable("preserve_interword_spaces", "1");
				_sharedTesseractEngine.SetVariable("user_defined_dpi", "300");
			}
			return _sharedTesseractEngine;
		}

		public void Dispose()
		{
			_sharedTesseractEngine?.Dispose();
		}

		private static byte[] OptimizeImageForOcr(byte[] imageBytes, int maxDimension = 2000, int quality = 85)
		{
			try
			{
				using var original = SKBitmap.Decode(imageBytes);
				if (original == null) return imageBytes;

				if (original.Width <= maxDimension && original.Height <= maxDimension && imageBytes.Length <= 1_500_000)
					return imageBytes;

				float scale = Math.Min((float)maxDimension / original.Width, (float)maxDimension / original.Height);
				if (scale >= 1f && imageBytes.Length <= 1_500_000) return imageBytes;

				var newWidth = (int)(original.Width * Math.Min(scale, 1f));
				var newHeight = (int)(original.Height * Math.Min(scale, 1f));

				var resized = original.Resize(new SKImageInfo(newWidth, newHeight), SKFilterQuality.High);
				if (resized == null) return imageBytes;

				using var image = SKImage.FromBitmap(resized);
				using var data = image.Encode(SKEncodedImageFormat.Jpeg, quality);
				resized.Dispose();

				return data.ToArray();
			}
			catch
			{
				return imageBytes;
			}
		}

		// Read is false when the service failed, and true with no text for a blank page.
		private async Task<(bool Read, string? Text)> ExtractTextWithGoogleVisionAsync(byte[] imageBytes, string? userId, CancellationToken cancellationToken)
		{
			if (string.IsNullOrWhiteSpace(_googleVisionApiKey))
				return (false, null);

			var requestBody = new
			{
				requests = new object[]
				{
					new
					{
						image = new
						{
							content = Convert.ToBase64String(imageBytes)
						},
						features = new object[]
						{
							new
							{
								type = "DOCUMENT_TEXT_DETECTION"
							}
						}
					}
				}
			};

			// Each page gets its own timeout (3 minutes) and stops when the request is cancelled.
			const int visionTimeoutSeconds = 180;

			for (int attempt = 1; attempt <= 2; attempt++)
			{
				try
				{
					using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
					timeoutCts.CancelAfter(TimeSpan.FromSeconds(visionTimeoutSeconds));
					var client = _httpClientFactory.CreateClient();
					using var response = await client.PostAsync(
						$"https://vision.googleapis.com/v1/images:annotate?key={_googleVisionApiKey}",
						new StringContent(JsonSerializer.Serialize(requestBody), Encoding.UTF8, "application/json"),
						timeoutCts.Token);

					if (!response.IsSuccessStatusCode)
					{
						var error = await response.Content.ReadAsStringAsync(CancellationToken.None);
						_logger.LogWarning("Google Vision OCR failed (attempt {Attempt}). Status={StatusCode}, Error={Error}", attempt, response.StatusCode, error);
						if (attempt < 2) { await Task.Delay(1000, cancellationToken); continue; }
						return (false, null);
					}

					var content = await response.Content.ReadAsStringAsync(CancellationToken.None);
					using var parsed = JsonDocument.Parse(content);

					var responseArray = parsed.RootElement.GetProperty("responses");
					var firstResponse = responseArray.EnumerateArray().FirstOrDefault();

					if (firstResponse.TryGetProperty("error", out var errorElem))
					{
						var apiError = errorElem.GetProperty("message").GetString();
						if (!string.IsNullOrWhiteSpace(apiError))
						{
							_logger.LogWarning("Google Vision OCR returned an API error. Error={Error}", apiError);
							return (false, null);
						}
					}

					string? text = null;
					if (firstResponse.TryGetProperty("fullTextAnnotation", out var fullText))
					{
						text = fullText.TryGetProperty("text", out var textElem) ? textElem.GetString()?.Trim() : null;
					}

					if (!string.IsNullOrWhiteSpace(text))
					{
						if (Guid.TryParse(userId, out var lawyerId) && lawyerId != Guid.Empty)
						{
							// Persist via Hangfire so a transient failure doesn't drop usage data.
							try
							{
								BackgroundJob.Enqueue<IAiUsageTrackingService>(s => s.RecordOcrUsageAsync(lawyerId, null, CancellationToken.None));
							}
							catch
							{
								// Hangfire might not be available (tests); fall back inline so usage is not silently dropped.
								await _trackingService.RecordOcrUsageAsync(lawyerId, null, CancellationToken.None);
							}
						}
					}

					return (true, text);
				}
				catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
				{
					throw;
				}
				catch (OperationCanceledException ex) when (!cancellationToken.IsCancellationRequested)
				{
					// This is a genuine timeout (not a client disconnect)
					_logger.LogWarning(ex, "Google Vision OCR timed out (attempt {Attempt}/{MaxAttempts}, timeout={Timeout}s)", attempt, 2, visionTimeoutSeconds);
					if (attempt < 2) { await Task.Delay(1000, cancellationToken); continue; }
					return (false, null);
				}
				catch (HttpRequestException ex)
				{
					// Transient network error — retry once
					_logger.LogWarning(ex, "Google Vision OCR network error (attempt {Attempt}/2)", attempt);
					if (attempt < 2) { await Task.Delay(1000, cancellationToken); continue; }
					return (false, null);
				}
				catch (Exception ex)
				{
					_logger.LogWarning("Google Vision OCR failed unexpectedly ({ErrorType})", ex.GetType().Name);
					return (false, null);
				}
			}

			return (false, null);
		}


		// 2️⃣ Send revised text + prompt to configured AI provider to generate case JSON
		public async Task<Result<CaseExtractionResultDto>> GenerateCaseFromTextAsync(string revisedText, List<AvailableCaseTypeDto> availableCaseTypes, string? userId, CancellationToken cancellationToken)
		{
			var chargeLawyerId = await ResolveLawyerProfileIdAsync(userId, cancellationToken);
			if (!chargeLawyerId.HasValue)
			{
				_logger.LogWarning("OCR generate-case rejected because lawyer profile could not be resolved. UserId={UserId}", RedactForLog(userId ?? string.Empty));
				return ApiExceptionResponse.Unauthorized<CaseExtractionResultDto>("تعذر تحديد حساب المحامي لاستخدام الذكاء الاصطناعي.");
			}

			const AiStepType analysisStepType = AiStepType.DocumentCaseAnalysis;
			var cost = _pointAccounting.ResolvePointCost(analysisStepType);
			var balanceResult = await _pointAccounting.GetCurrentBalanceAsync(chargeLawyerId.Value, cancellationToken);
			if (!balanceResult.Succeeded || balanceResult.Data == null)
			{
				return Result<CaseExtractionResultDto>.Error(balanceResult.StatusCode, balanceResult.Message);
			}

			if (cost > 0 && balanceResult.Data.Available < cost)
			{
				return Result<CaseExtractionResultDto>.Error(
					HttpStatusCode.PaymentRequired,
					"رصيد النقاط غير كافٍ لتحليل المستند وإنشاء قضية جديدة.");
			}

			// 📁 قراءة prompt من ملف الجذر
			var promptFilePath = Path.Combine(_contentRootPath, "wwwroot", "prompts", "OCR", "ocr-extraction.txt");
			if (!File.Exists(promptFilePath))
				return ApiExceptionResponse.BadRequest<CaseExtractionResultDto>("Prompt file not found");

			var promptTemplate = await _promptCache.GetAsync(Path.Combine("OCR", "ocr-extraction.txt"), cancellationToken);
			var finalPrompt = promptTemplate.Replace("{facts_text}", "[النص داخل <user_facts> في رسالة المستخدم]");

			// Inject available case types so the AI can select and return matching IDs
			if (availableCaseTypes.Count > 0)
			{
				var typesBlock = string.Join("\n", availableCaseTypes.Select(t => $"  - id: {t.Id}, title: \"{t.Title}\""));
				finalPrompt = finalPrompt.Replace("{available_case_types}", typesBlock);
			}
			else
			{
				finalPrompt = finalPrompt.Replace("{available_case_types}", "(لا توجد أنواع متاحة)");
			}

			var aiProvider = _aiProviderFactory.GetProvider();
			var analysisModel = await _aiProviderFactory.GetModelForStepAsync(analysisStepType);
			var aiResult = await aiProvider.SendChatCompletionAsync(
				finalPrompt,
				SanitizePromptInput(revisedText) + "\n\nاستخرج بيانات القضية بناءً على التعليمات الموضحة وأعد كائن JSON كامل.",
				AIRequestOptions.Default with
				{
					Temperature = 0,
					MaxTokens = AIRequestOptions.GeminiMaxOutputTokens,
					Model = analysisModel,
					StepType = analysisStepType
				},
				cancellationToken);

			if (!aiResult.Succeeded || string.IsNullOrWhiteSpace(aiResult.Data?.Content))
			{
				_logger.LogError("AI provider failed to generate case data. Provider={Provider}, Error={Error}", aiProvider.ProviderName, aiResult.Message);
				return ApiExceptionResponse.ServerError<CaseExtractionResultDto>("Failed to generate case data");
			}

			string aiResponse = AnalysisHelpers.TryExtractJsonPayload(aiResult.Data.Content);

			if (chargeLawyerId.Value != Guid.Empty)
			{
				try
				{
						BackgroundJob.Enqueue<IAiUsageTrackingService>(s => s.RecordGeminiUsageAsync(chargeLawyerId.Value, null, analysisStepType, analysisModel, aiResult.Data.Usage, CancellationToken.None, null, null, null));
				}
				catch
				{
					await _trackingService.RecordGeminiUsageAsync(chargeLawyerId.Value, null, analysisStepType, analysisModel, aiResult.Data.Usage, CancellationToken.None);
				}
			}

			try
			{
				// Gemini sometimes returns just a string array (e.g. ["مدني","صحة توقيع"])
				// instead of the full CaseExtractionResultDto object. Handle gracefully.
				var trimmedResponse = aiResponse.TrimStart();
				if (trimmedResponse.StartsWith("["))
				{
					_logger.LogWarning("AI returned a plain array instead of the expected object. Wrapping into CaseExtractionResultDto.");
					var typeNames = JsonSerializer.Deserialize<List<string>>(aiResponse, Common.JsonOptions.Deserialize);
					var fallbackDto = new CaseExtractionResultDto
					{
						Types = typeNames ?? new List<string>(),
						Type = typeNames?.FirstOrDefault() ?? string.Empty,
					};

					var fallbackChargeResult = await ChargeGenerateCasePointAsync(chargeLawyerId.Value, analysisStepType, cost, cancellationToken);
					if (!fallbackChargeResult.Succeeded)
					{
						return Result<CaseExtractionResultDto>.Error(fallbackChargeResult.StatusCode, fallbackChargeResult.Message);
					}

					return ApiExceptionResponse.Success(fallbackDto, "Case data generated successfully (partial — types only)");
				}

				var caseData = JsonSerializer.Deserialize<CaseExtractionResultDto>(aiResponse, Common.JsonOptions.Deserialize);
				if (caseData == null)
					return ApiExceptionResponse.ServerError<CaseExtractionResultDto>("Failed to parse generated case data.");

				_logger.LogInformation("Case JSON generated successfully");

				var caseChargeResult = await ChargeGenerateCasePointAsync(chargeLawyerId.Value, analysisStepType, cost, cancellationToken);
				if (!caseChargeResult.Succeeded)
				{
					return Result<CaseExtractionResultDto>.Error(caseChargeResult.StatusCode, caseChargeResult.Message);
				}

				return ApiExceptionResponse.Success(caseData, "Case data generated successfully");
			}
			catch (JsonException ex)
			{
				_logger.LogError("Failed to deserialize Gemini response. {RedactedPayload} ({ErrorType})", RedactForLog(aiResponse), ex.GetType().Name);
				return ApiExceptionResponse.ServerError<CaseExtractionResultDto>("عذراً، فشل تحليل البيانات المستخرجة من الذكاء الاصطناعي بسبب استجابة غير مكتملة أو غير صالحة. يرجى المحاولة مرة أخرى.");
			}
		}

		private async Task<Guid?> ResolveLawyerProfileIdAsync(string? userId, CancellationToken cancellationToken)
		{
			if (!Guid.TryParse(userId, out var parsedId) || parsedId == Guid.Empty)
				return null;

			var lawyer = await _unitOfWork.Repository<Core.Models.Lawyer>()
				.FirstOrDefaultAsync(x => x.Id == parsedId || x.ApplicationUserId == parsedId, cancellationToken);

			return lawyer?.Id;
		}

		private Task<Result<AiPointBalanceDto>> ChargeOcrExtractionPointAsync(Guid lawyerId, int cost, CancellationToken cancellationToken)
		{
			var message = cost == 0
				? "تم استخراج النصوص من المستندات بنجاح دون خصم أي نقاط."
				: $"تم خصم {cost} نقاط بعد استخراج النصوص من المستندات بنجاح.";

			return _pointAccounting.ChargeSuccessfulDirectActionAsync(
				lawyerId,
				AiStepType.Ocr,
				cost,
				null,
				"ocr-extraction",
				null,
				message,
				cancellationToken);
		}

		private Task<Result<AiPointBalanceDto>> ChargeGenerateCasePointAsync(Guid lawyerId, AiStepType stepType, int cost, CancellationToken cancellationToken)
		{
			var message = cost == 0
				? "تم تحليل المستند وإنشاء بيانات القضية بنجاح دون خصم أي نقاط."
				: $"تم خصم {cost} نقاط بعد تحليل المستند وإنشاء بيانات القضية بنجاح.";

			return _pointAccounting.ChargeSuccessfulDirectActionAsync(
				lawyerId,
				stepType,
				cost,
				null,
				"ocr-generate-case",
				null,
				message,
				cancellationToken);
		}


		private static int CountPdfPages(IFormFile file)
		{
			using var stream = file.OpenReadStream();
#pragma warning disable CA1416
			return Conversion.GetPageCount(stream);
#pragma warning restore CA1416
		}

		private static IEnumerable<byte[]> RenderPdfPages(Stream pdfStream)
		{
			if (pdfStream.CanSeek)
				pdfStream.Position = 0;

				if (!(OperatingSystem.IsWindows() || OperatingSystem.IsLinux() || OperatingSystem.IsMacOS() || OperatingSystem.IsAndroidVersionAtLeast(31)))
					throw new PlatformNotSupportedException("PDF image conversion is only supported on Windows, Linux, macOS, or Android 31+.");

#pragma warning disable CA1416
				var bitmaps = Conversion.ToImages(pdfStream);
#pragma warning restore CA1416

			foreach (var bitmap in bitmaps)
			{
				using var ms = new MemoryStream();
				using (bitmap)
					bitmap.Encode(ms, SKEncodedImageFormat.Png, 100);
				yield return ms.ToArray();
			}
		}

        public static class OcrHelper
        {
            public static async Task<string> ExtractTextAsync(TesseractEngine engine, Stream imageStream, CancellationToken cancellationToken)
            {
                try
                {

                    // 📸 تحميل الصورة إلى الذاكرة
                    using var img = Pix.LoadFromMemory(await ToByteArrayAsync(imageStream, cancellationToken));

                    // 🔍 تنفيذ عملية OCR
                    var pageModes = new[]
                    {
						PageSegMode.Auto,
						PageSegMode.SingleBlock,
						PageSegMode.SparseText
                    };

					string bestText = string.Empty;

					foreach (var pageMode in pageModes)
					{
						using var page = engine.Process(img, pageMode);
						var candidate = page.GetText()?.Trim() ?? string.Empty;
						if (candidate.Length > bestText.Length)
							bestText = candidate;
					}

                    return bestText;
                }
                catch (TesseractException ex)
                {
                    throw new Exception($"فشل تهيئة محرك Tesseract: {ex.Message}\nتحقق من وجود مجلد tessdata ومسار اللغة العربية.");
                }
            }

            private static async Task<byte[]> ToByteArrayAsync(Stream input, CancellationToken cancellationToken)
            {
                using var ms = new MemoryStream();
                await input.CopyToAsync(ms, cancellationToken);
                return ms.ToArray();
            }
        }

		private static async Task<byte[]> ToByteArrayAsync(Stream input, CancellationToken cancellationToken)
		{
			using var ms = new MemoryStream();
			await input.CopyToAsync(ms, cancellationToken);
			return ms.ToArray();
		}

		private static string RedactForLog(string raw)
		{
			if (string.IsNullOrEmpty(raw)) return "(empty)";
			var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw)))[..16];
			return $"[SHA256:{hash}] (len={raw.Length})";
		}

		private static string SanitizePromptInput(string? raw)
		{
			if (string.IsNullOrEmpty(raw))
				return "<user_facts></user_facts>";

			var sanitized = raw
				.Replace("{facts_text}", string.Empty, StringComparison.OrdinalIgnoreCase)
				.Replace("{available_case_types}", string.Empty, StringComparison.OrdinalIgnoreCase);

			const int maxPromptInputLength = 200_000;
			if (sanitized.Length > maxPromptInputLength)
				sanitized = sanitized[..maxPromptInputLength];

			return AnalysisHelpers.AsData("user_facts", sanitized);
		}


    }
}
