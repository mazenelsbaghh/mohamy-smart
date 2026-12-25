import DocumentSignals from '../cases/subPagesCases/DocumentSignals';
import { OfficeButton, OfficeContext, OfficeHeader, OfficeHomeTrail, OfficeTextDivider } from '../../components/office/OfficeUI';
import OfficeReader from '../../components/office/OfficeReader';
import { ListChecks, Files, Upload, Scan, PenLine, ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import usePageTitle from '../../hooks/usePageTitle';
import { Container } from'@mohamy/shared-ui';
import'./Documents.css';


import { BsFileEarmarkText } from'react-icons/bs';
import { useEffect, useRef, useState, useCallback, useMemo } from'react';
import { useAppDispatch, useAppSelector } from'../../hooks/reduxHooks';
import thunkOcrExtract from'../../redux/ocr/thunk/thunkOcrExtract';
import { appendOcrResults, setOcrPageText, excludeBlankOcrPage, setOcrReviewPosition, setManualText, clearOcrSession,
 type OcrReviewPosition, type TOcrPersistedResult } from'../../redux/ocr/ocrSlice';
import { reviewedDocumentName } from '../../redux/ocr/reviewedCaseDocuments';

import { sileo } from"sileo";
import { useDisclosure } from'@heroui/react';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { Link, useLocation } from 'react-router-dom';
import AddNewCaseFromOCRForm from'../../components/forms/AddNewCaseFromOCRForm';
import ReviewSourceImage from './ReviewSourceImage';
import { MAX_BATCH_FILES, MAX_BATCH_PAGES, MAX_FILE_SIZE_MB, filesToUpload } from './documentBatch';
import thunkGenerateCase from'../../redux/ocr/thunk/thunkGenerateCase';
import thunkGetAllCaseType from'../../redux/caseType/thunk/thunkGetAllCaseType';
import thunkGetAiPointBalance from'../../redux/subscription/thunk/thunkGetAiPointBalance';

const DOCUMENT_ACCEPT = '.pdf,application/pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const IMAGE_ACCEPT = 'image/jpeg,image/jpg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

type TPreparedProcessingFile = {
 file: File;
 sourceType:'image' |'pdf' |'word';
 sourceFileName?: string;
 sourceFile?: File;
 pageNumber?: number;
 totalPages?: number;
 extractedText?: string;
};

type CasePreparationInput = {
 ownerId?: string;
 text: string;
 caseTypes: string;
};

async function preparationFingerprint(text: string, caseTypes: string): Promise<string | undefined> {
 if (!globalThis.crypto?.subtle) return undefined;
 const bytes = new TextEncoder().encode(JSON.stringify([text, caseTypes]));
 const digest = await crypto.subtle.digest('SHA-256', bytes);
 return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

type TProcessingStatus = {
 phase: 'idle' | 'preparing' | 'uploading' | 'extracting';
 label: string;
 detail?: string;
 percent?: number;
};

type ActiveDocumentRead = {
 controller: AbortController;
 ownerId?: string;
 keepReviewPosition: boolean;
};

const idleProcessing: TProcessingStatus = { phase: 'idle', label: '' };

const fileToPreviewDataUrl = (file: File, maxWidth = 900): Promise<string> => {
 return new Promise((resolve) => {
 const reader = new FileReader();
 reader.onload = () => {
 const image = new Image();
 image.onload = () => {
 const scale = Math.min(1, maxWidth / image.width);
 const canvas = document.createElement('canvas');
 canvas.width = Math.max(1, Math.round(image.width * scale));
 canvas.height = Math.max(1, Math.round(image.height * scale));
 const context = canvas.getContext('2d');
 if (!context) {
 resolve(reader.result as string);
 return;
 }
 context.drawImage(image, 0, 0, canvas.width, canvas.height);
 resolve(canvas.toDataURL('image/jpeg', 0.76));
 };
 image.onerror = () => resolve(reader.result as string);
 image.src = reader.result as string;
 };
 reader.onerror = () => resolve('');
 reader.readAsDataURL(file);
 });
};

const prepareImageForOcrUpload = (file: File, maxDimension = 2200, quality = 0.86): Promise<File> => {
 return new Promise((resolve, reject) => {
 const reader = new FileReader();
 reader.onload = () => {
 const image = new Image();
 image.onload = () => {
 const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
 const canvas = document.createElement('canvas');
 canvas.width = Math.max(1, Math.round(image.width * scale));
 canvas.height = Math.max(1, Math.round(image.height * scale));
 const context = canvas.getContext('2d');
 if (!context) {
 reject(new Error('تعذّر تجهيز الصورة قبل الرفع.'));
 return;
 }

 context.drawImage(image, 0, 0, canvas.width, canvas.height);
 canvas.toBlob((blob) => {
 if (!blob) {
 reject(new Error('تعذّر تحويل الصورة إلى صيغة JPEG مدعومة.'));
 return;
 }

 const baseName = file.name.replace(/\.[^.]+$/,'') ||'ocr-image';
 resolve(new File([blob], `${baseName}.jpg`, {
 type:'image/jpeg',
 lastModified: file.lastModified,
 }));
 },'image/jpeg', quality);
 };
 image.onerror = () => {
 const canUploadOriginal = ['image/jpeg','image/png','image/webp'].includes(file.type);
 if (canUploadOriginal) {
 resolve(file);
 return;
 }
 reject(new Error('صيغة الصورة غير مدعومة. من فضلك ارفع الصورة بصيغة JPG أو PNG.'));
 };
 image.src = reader.result as string;
 };
 reader.onerror = () => reject(new Error('تعذّر قراءة الصورة قبل الرفع.'));
 reader.readAsDataURL(file);
 });
};

const formatFileSize = (bytes?: number) => {
 if (!bytes) return '';
 const megabytes = bytes / (1024 * 1024);
 return `${megabytes.toFixed(megabytes >= 10 ? 0 : 1)} م.ب`;
};

const getExtension = (fileName: string) => fileName.split('.').pop()?.toLowerCase() || '';

const isPdfFile = (file: File) =>
 file.type ==='application/pdf' || getExtension(file.name) ==='pdf';

const isWordFile = (file: File) =>
 file.type ==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
 || getExtension(file.name) ==='docx';

const isSupportedImageFile = (file: File) => {
 const extension = getExtension(file.name);
 return file.type.startsWith('image/') || ['jpg','jpeg','png','webp','heic','heif'].includes(extension);
};

const normalizeSupportedFile = (file: File): File => {
 if (isPdfFile(file) && file.type !=='application/pdf') {
 return new File([file], file.name ||'document.pdf', { type:'application/pdf', lastModified: file.lastModified });
 }

 if (!file.type && isSupportedImageFile(file)) {
 const extension = getExtension(file.name);
 const mimeType = extension ==='jpg' ?'image/jpeg' : `image/${extension}`;
 return new File([file], file.name, { type: mimeType, lastModified: file.lastModified });
 }

 return file;
};

const extractTextFromDocx = async (file: File): Promise<string> => {
 const { default: JSZip } = await import("jszip");
 const zip = await JSZip.loadAsync(await file.arrayBuffer());
 const documentXml = await zip.file('word/document.xml')?.async('text');
 if (!documentXml) throw new Error('لا يمكن قراءة محتوى ملف Word.');

 const xml = new DOMParser().parseFromString(documentXml,'application/xml');
 const paragraphs = Array.from(xml.getElementsByTagName('w:p'));
 const lines = paragraphs.map((paragraph) => {
 return Array.from(paragraph.getElementsByTagName('w:t'))
 .map((node) => node.textContent ??'')
 .join('');
 }).map((line) => line.trim()).filter(Boolean);

 return lines.join('\n');
};

const Documents = () => {


  usePageTitle('المستندات');

 const { hash } = useLocation();
 const { isOpen, onOpen, onClose } = useDisclosure({ defaultOpen: hash === '#manual' });
 const pickerRef = useRef<HTMLDivElement>(null);
 const caseFormOpener = useRef<HTMLButtonElement>(null);
 const [readIssue, setReadIssue] = useState<{message: string; billing?: boolean} | null>(null);
 const [confirmClear, setConfirmClear] = useState(false);
 const [useExtractedData, setUseExtractedData] = useState(false);
 const [preparedInput, setPreparedInput] = useState<CasePreparationInput | null>(null);
 const [preparationFailure, setPreparationFailure] = useState<(CasePreparationInput & { message: string }) | null>(null);
 const [fingerprintedInput, setFingerprintedInput] = useState<{
   text: string;
   caseTypes: string;
   fingerprint?: string;
 }>();
 const preparingCase = useRef(false);
 useEffect(() => {
   if (hash === '#choose-files') pickerRef.current?.focus();
 }, [hash]);

 useEffect(() => {
   if (isOpen) return;
   const opener = caseFormOpener.current;
   if (!opener) return;
   caseFormOpener.current = null;
   // Preparing the case disables the launcher before the dialog can remember it.
   const frame = requestAnimationFrame(() => {
     if (opener.isConnected && !opener.disabled) opener.focus({ preventScroll: true });
   });
   return () => cancelAnimationFrame(frame);
 }, [isOpen]);

 const dispatch = useAppDispatch();
 const { caseType, loading: caseTypesLoading } = useAppSelector((state) => state.caseType);
 const { loading, ownerId, generatedCase, generatedCaseFingerprint, ocrResults: results, reviewPosition, manualText } = useAppSelector((state) => state.ocr);
 const preparationText = useMemo(
   () => [results.map(page => page.text).join('\n'), manualText].filter(text => text.trim()).join('\n\n---\n\n'),
   [results, manualText],
 );
 const preparationCaseTypes = useMemo(
   () => JSON.stringify(caseType.map(({ id, title }) => [id, title])),
   [caseType],
 );
 useEffect(() => {
   if (!preparationText.trim()) return;
   let current = true;
   void preparationFingerprint(preparationText, preparationCaseTypes)
     .catch(() => undefined)
     .then(fingerprint => {
       if (current) setFingerprintedInput({ text: preparationText, caseTypes: preparationCaseTypes, fingerprint });
     });
   return () => { current = false; };
 }, [preparationText, preparationCaseTypes]);
 const isCurrentFingerprint = fingerprintedInput?.text === preparationText && fingerprintedInput.caseTypes === preparationCaseTypes;
 const currentFingerprint = isCurrentFingerprint ? fingerprintedInput.fingerprint : undefined;
 const isCheckingPreparation = Boolean(preparationText.trim()) &&
   (!isCurrentFingerprint || caseTypesLoading === 'idle' || caseTypesLoading === 'pending');
 const canReusePreparation = Boolean(generatedCase && (
   (currentFingerprint && currentFingerprint === generatedCaseFingerprint) ||
   (!generatedCaseFingerprint && preparedInput?.ownerId === ownerId &&
     preparedInput?.text === preparationText && preparedInput.caseTypes === preparationCaseTypes)
 ));
 const preparationMessage = preparationFailure?.text === preparationText &&
   preparationFailure.ownerId === ownerId && preparationFailure.caseTypes === preparationCaseTypes
   ? preparationFailure.message : undefined;
 const preparationError = preparationMessage && (
   <p id="document-preparation-issue" className="office-document-read-issue office-document-preparation-issue" role="alert">
     {preparationMessage}
   </p>
 );
 const preparationLabel = canReusePreparation ? 'استكمل حفظ الوقائع' : 'تجهيز بيانات القضية · نقطة واحدة';
 const { pageIndex: currentPage, side: reviewSide } = reviewPosition;
 const reviewedPage = results[currentPage];
 const reviewedFileName = reviewedPage && reviewedDocumentName(reviewedPage);
 const firstBlankPage = results.findIndex(page => !page.text.trim());
 const currentPageNeedsText = reviewedPage?.text.trim() === '';
 const pageNeedingText = currentPageNeedsText ? currentPage : firstBlankPage;
 const showMissingTextNotice = pageNeedingText !== -1 &&
   (pageNeedingText !== currentPage || reviewSide === 'image');
 const reviewListRef = useRef<HTMLDivElement>(null);
 const reviewPagePickerRef = useRef<HTMLSelectElement>(null);
 const textHeadingRef = useRef<HTMLHeadingElement>(null);
 const pendingReviewNavigation = useRef<'page' | 'text' | 'upload' | null>(null);
 const activeRead = useRef<ActiveDocumentRead | null>(null);

 const keepReviewPositionDuringRead = () => {
   if (activeRead.current) activeRead.current.keepReviewPosition = true;
 };

 const openReviewPosition = (position: OcrReviewPosition, target: 'page' | 'text' = 'page') => {
   if (position.pageIndex === currentPage && position.side === reviewSide) return;
   keepReviewPositionDuringRead();
   pendingReviewNavigation.current = target;
   dispatch(setOcrReviewPosition(position));
 };

 const moveReviewPage = (direction: -1 | 1) => {
   const pageIndex = currentPage + direction;
   if (pageIndex === 0 || pageIndex === results.length - 1) {
     reviewPagePickerRef.current?.focus({ preventScroll: true });
   }
   openReviewPosition({ pageIndex, side: reviewSide });
 };

 useEffect(() => {
   const target = pendingReviewNavigation.current;
   if (!target) return;
   pendingReviewNavigation.current = null;
   if (target === 'upload') {
     pickerRef.current?.focus();
     return;
   }
   reviewListRef.current?.scrollIntoView({ block: 'start' });
   if (target === 'text') textHeadingRef.current?.focus({ preventScroll: true });
 }, [currentPage, reviewSide, results.length]);

  const { aiPointBalance, error: subscriptionError } = useAppSelector((state) => state.subscription);

 const documentInputRef = useRef<HTMLInputElement | null>(null);
 useEffect(() => () => activeRead.current?.controller.abort(), []);
 const [processingStatus, setProcessingStatus] = useState(idleProcessing);

 const handleCancelProcessing = useCallback(() => {
  activeRead.current?.controller.abort();
  activeRead.current = null;
  setProcessingStatus(idleProcessing);
  sileo.show({ title: 'تم إلغاء قراءة المستندات' });
  }, []);

  const validateOcrAccess = useCallback(async (signal: AbortSignal): Promise<boolean> => {
    try {
      const balance = aiPointBalance && !subscriptionError ? aiPointBalance : await dispatch(thunkGetAiPointBalance()).unwrap();
      if (signal.aborted) return false;
      if (balance.subscriptionActive === false || balance.available < 1) {
        setReadIssue({billing: true, message: balance.subscriptionActive === false
          ? 'قراءة الصور وملفات PDF تحتاج اشتراكًا نشطًا. يمكنك فتح القضية يدويًا.'
          : 'قراءة الدفعة تحتاج نقطة واحدة. يمكنك فتح القضية يدويًا.'});
        return false;
      }
      return true;
    } catch {
      if (!signal.aborted) {
        setReadIssue({message: 'تعذّر التحقق من الرصيد. أعد اختيار الملف بعد الاتصال أو أدخل بيانات القضية يدويًا.'});
      }
      return false;
    }
  }, [dispatch, aiPointBalance, subscriptionError]);

 const handleDocumentClick = () => {
 documentInputRef.current?.click();
 };

 const convertPdfToImages = async (
 pdfFile: File,
 signal: AbortSignal,
 pagesLeft: number,
 onProgress?: (completedPages: number, totalPages: number) => void
 ): Promise<File[]> => {
 const pdfjsLib = await import('pdfjs-dist');
 signal.throwIfAborted();
 pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
 'pdfjs-dist/build/pdf.worker.min.mjs',
 import.meta.url,
).toString();
 const arrayBuffer = await pdfFile.arrayBuffer();
 signal.throwIfAborted();
 const task = pdfjsLib.getDocument({ data: arrayBuffer });
 try {
 const pdf = await task.promise;
 const numPages = pdf.numPages;
 if (pdf.numPages > pagesLeft) {
 setReadIssue({ message: `الدفعة الواحدة ${MAX_BATCH_PAGES.toLocaleString('ar-EG')} صفحة بحد أقصى، والملف «${pdfFile.name}» يحتوي على ${pdf.numPages.toLocaleString('ar-EG')} صفحة. قسّم الملف أو اقرأ الملفات على دفعات.` });
 return [];
 }
 const imageFiles: File[] = [];

 for (let i = 1; i <= numPages; i++) {
 signal.throwIfAborted();
 const page = await pdf.getPage(i);
 const viewport = page.getViewport({ scale: 2.0 });
 const canvas = document.createElement('canvas');
 const context = canvas.getContext('2d');
 canvas.height = viewport.height;
 canvas.width = viewport.width;

 await page.render({ canvas, canvasContext: context!, viewport }).promise;

 const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve,'image/png'));
 if (!blob) throw new Error('تعذّر تجهيز إحدى الصفحات.');
 const fileName = `${pdfFile.name.replace(/\.pdf$/i,'')}_page_${i}.png`;
 const file = new File([blob], fileName, { type:'image/png' });
 imageFiles.push(file);

 signal.throwIfAborted();
 onProgress?.(i, numPages);
 }

 return imageFiles;
 } finally {
 await task.destroy();
 }
 };

 const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
   const files=Array.from(e.target.files || []); e.target.value=''; void processFiles(files);
 };
 const processFiles = async (files:File[]) => {
  if (!files.length || activeRead.current) return;
  if (files.length > MAX_BATCH_FILES) {
    setReadIssue({ message: `الحد الأقصى في الدفعة الواحدة ${MAX_BATCH_FILES.toLocaleString('ar-EG')} ملفًا. اقرأ الملفات على دفعات.` });
    return;
  }

  const oversized = files.find(file => file.size > MAX_FILE_SIZE_MB * 1024 * 1024);
  if (oversized) {
    setReadIssue({ message: `الملف «${oversized.name}» يتجاوز الحد الأقصى (${MAX_FILE_SIZE_MB.toLocaleString('ar-EG')} ميجابايت).` });
    return;
  }

  const unsupported = files.find(file => !isPdfFile(file) && !isSupportedImageFile(file) && !isWordFile(file));
  if (unsupported) {
    setReadIssue({ message: `صيغة الملف «${unsupported.name}» غير مدعومة. اختر صورة أو ملف PDF أو Word بصيغة DOCX.` });
    return;
  }

  const selectedFiles = files.map(normalizeSupportedFile);
  const controller = new AbortController();
  const read: ActiveDocumentRead = { controller, ownerId, keepReviewPosition: false };
  activeRead.current = read;
  setProcessingStatus({ phase: 'preparing', label: 'جارٍ تجهيز المستندات' });
  try {

  const hasOcrFiles = selectedFiles.some(f => isPdfFile(f) || isSupportedImageFile(f));
  setReadIssue(null);
  const canScan = !hasOcrFiles || await validateOcrAccess(controller.signal);
  if (controller.signal.aborted) return;

 if (!results.length) window.scrollTo({ top: 0, behavior: 'smooth' });

 let allFilesToProcess: TPreparedProcessingFile[] = [];
 let pagesLeft = MAX_BATCH_PAGES - selectedFiles.filter(file => !isPdfFile(file) && isSupportedImageFile(file)).length;

 for (const file of selectedFiles) {
 if (controller.signal.aborted) return;
 if (isPdfFile(file)) {
 try {
	 setProcessingStatus({
	 phase:'preparing',
	 label: `جاري تجهيز صفحات ${file.name}...`,
	 detail:'نقرأ ملف PDF ونحوّله إلى صفحات قابلة لاستخراج النص.',
	 percent: undefined,
	 });

 const extractedImages = await convertPdfToImages(file, controller.signal, pagesLeft, (completedPages, totalPages) => {
	 setProcessingStatus({
	 phase:'preparing',
	 label: `جاري تجهيز PDF: تم تجهيز ${completedPages} من ${totalPages} صفحة`,
	 detail:'هذه المرحلة تتم على جهازك قبل تحميل الصفحات للخادم.',
	 percent: Math.round((completedPages / totalPages) * 100),
	 });
 });

 if (!extractedImages.length) return;
 pagesLeft -= extractedImages.length;
 allFilesToProcess = [
 ...allFilesToProcess,
 ...extractedImages.map((preparedFile, index) => ({
 file: preparedFile,
 sourceType:'pdf' as const,
 sourceFileName: file.name,
 sourceFile: file,
 pageNumber: index + 1,
 totalPages: extractedImages.length,
 })),
 ];
 } catch {
 if (controller.signal.aborted) return;
 sileo.error({
 title:'تعذّر قراءة ملف PDF',
 description: `الملف «${file.name}» غير صالح أو محمي بكلمة مرور. جرّب فتحه وحفظ نسخة PDF جديدة ثم ارفعه مرة أخرى.`,
 duration: 8000,
 });
 return;
 }
 } else if (isSupportedImageFile(file)) {
 allFilesToProcess.push({
 file,
 sourceType:'image',
 });
 } else {
 try {
 const extractedText = await extractTextFromDocx(file);
 allFilesToProcess.push({
 file,
 sourceType:'word',
 extractedText,
 });
 } catch {
 sileo.error({
 title:'تعذّر قراءة ملف Word',
 description: `لم نتمكن من قراءة «${file.name}». تأكد أنه ملف DOCX سليم ثم حاول مرة أخرى.`,
 duration: 8000,
 });
 return;
 }
 }
 }

 if (allFilesToProcess.length && !controller.signal.aborted) {
   await handleUpload(allFilesToProcess, read, canScan);
 }
 } finally {
   if (activeRead.current === read) {
     activeRead.current = null;
     setProcessingStatus(idleProcessing);
   }
 }
 };
 const handleUpload = async (selectedFiles: TPreparedProcessingFile[], read: ActiveDocumentRead, canScan: boolean) => {
 const { controller } = read;
 setProcessingStatus({ phase: 'preparing', label: 'جارٍ تجهيز الصفحات للقراءة' });

	 const ocrFiles = selectedFiles.filter(page => page.sourceType !== 'word');
 const scannedText = new Map<File, { text: string; imageUrl: string }>();

 const previewUrls = await Promise.all(ocrFiles.map(({file}) => fileToPreviewDataUrl(file).catch(() => '')));
 ocrFiles.forEach(({file}, index) => scannedText.set(file, { text: '', imageUrl: previewUrls[index] }));
 let extractionFailed = !canScan;
 if (canScan && !controller.signal.aborted && ocrFiles.length > 0) {
	 setProcessingStatus({
	 phase:'uploading',
	 label:'جاري تحميل الملف',
	 detail: `يتم تحميل ${ocrFiles.length} صورة/صفحة للخادم. بعد التحميل سيبدأ استخراج النصوص تلقائيًا.`,
	 });

 try {
 const uploadFiles = await Promise.all(filesToUpload(ocrFiles).map(file =>
   file.type.startsWith('image/') ? prepareImageForOcrUpload(file) : file,
 ));
 if (controller.signal.aborted) return;
 const pageTexts = await dispatch(thunkOcrExtract({
   files: uploadFiles,
   signal: controller.signal,
   onUploadProgress: ({ loaded, total, percent }) => {
     if (controller.signal.aborted) return;
     if (percent !== undefined && percent >= 100) {
       setProcessingStatus({ phase: 'extracting', label: 'جارٍ استخراج النصوص' });
       return;
     }
     setProcessingStatus({
       phase: 'uploading',
       label: 'جارٍ رفع المستند',
       detail: total ? `تم رفع ${formatFileSize(loaded)} من ${formatFileSize(total)}` : undefined,
       percent,
     });
   },
 })).unwrap();

 ocrFiles.forEach(({ file }, index) => {
   scannedText.set(file, { text: pageTexts[index] || '', imageUrl: previewUrls[index] || '' });
 });
 } catch (errorMessage) {
  if (!controller.signal.aborted) {
  extractionFailed = true;
  const isQuotaOrSubscriptionError = typeof errorMessage === 'string' &&
    (errorMessage.includes('اشتراك') || errorMessage.includes('نقاط') || errorMessage.includes('رصيد'));

  setReadIssue({ billing: isQuotaOrSubscriptionError, message: isQuotaOrSubscriptionError
    ? String(errorMessage) : 'تعذّرت قراءة الملف. راجع الصورة واكتب النص أو اختر صورة أوضح.' });
 }
 }
 }

 if (controller.signal.aborted) return;
 const newPages = selectedFiles.map(({ file, extractedText, sourceType, sourceFileName, pageNumber, totalPages }): TOcrPersistedResult => ({
   fileName: sourceFileName ?? file.name,
   text: extractedText ?? scannedText.get(file)?.text ?? '',
   imageUrl: scannedText.get(file)?.imageUrl || '',
   fileType: sourceType === 'pdf' ? 'pdf-page' : sourceType,
   pageNumber,
   totalPages,
 }));
 dispatch(appendOcrResults({ ownerId: read.ownerId, pages: newPages, keepReviewPosition: read.keepReviewPosition }));
 dispatch(thunkGetAiPointBalance());

 if (!extractionFailed) {
   if (newPages.some(r => !r.text.trim())) {
     sileo.error({ title: 'بعض الصفحات خالية من النص. راجعها قبل المتابعة.' });
   } else {
     sileo.success({ title: read.keepReviewPosition ? 'تمت إضافة الصفحات للمراجعة' : 'النص جاهز للمراجعة' });
   }
 }
 };

 const isBusy = processingStatus.phase !== 'idle';
 const isPreparingCase = loading === 'pending' && !isBusy;
 const prepareCase = async () => {
   if (preparingCase.current || loading === 'pending' || isBusy || isCheckingPreparation || firstBlankPage !== -1) return;
   setPreparationFailure(null);
   const preparationInput = { ownerId, text: preparationText, caseTypes: preparationCaseTypes };
   if (!preparationText.trim()) {
     setPreparationFailure({ ...preparationInput, message: 'أضف نص الوقائع قبل تجهيز بيانات القضية.' });
     return;
   }
   if (!canReusePreparation) {
     preparingCase.current = true;
     try {
       const preparedCase = await dispatch(thunkGenerateCase({
         revisedText: preparationText, availableCaseTypes: caseType, inputFingerprint: currentFingerprint,
       })).unwrap();
       if (!preparedCase) {
         setPreparationFailure({ ...preparationInput, message: 'لم ترجع بيانات القضية. أعد المحاولة.' });
         return;
       }
       setPreparedInput(currentFingerprint ? null : preparationInput);
       void dispatch(thunkGetAiPointBalance());
     } catch (error) {
       const message = typeof error === 'string' && error.trim() ? error : 'تعذّر تجهيز بيانات القضية. أعد المحاولة.';
       setPreparationFailure({ ...preparationInput, message });
       return;
     } finally {
       preparingCase.current = false;
     }
   }
   setUseExtractedData(true);
   onOpen();
 };

 const handleClearSession = () => {
 setConfirmClear(false);
 setPreparedInput(null);
 setPreparationFailure(null);
 setReadIssue(null);
 dispatch(clearOcrSession());
 };

 useEffect(() => {
 dispatch(thunkGetAllCaseType());
 }, [dispatch]);

 const progressPercent = processingStatus.percent;
 const progressNotice = isBusy && (
   <div className="documents-progress">
     <div role="status" className="documents-progress__copy">
       <p className="documents-progress__title">{processingStatus.label}</p>
       {!reviewedPage && processingStatus.detail && (
         <p className="documents-progress__detail">{processingStatus.detail}</p>
       )}
     </div>
     <OfficeButton secondary onClick={handleCancelProcessing}>إلغاء القراءة</OfficeButton>
     {progressPercent !== undefined && (
       <progress aria-label={processingStatus.label} value={progressPercent} max={100} />
     )}
   </div>
 );
 const readIssueNotice = readIssue && (
   <div role="alert" className="office-document-read-issue">
     <p>{readIssue.message}</p>
     {readIssue.billing && <Link className="underline" to="/subscription">عرض الباقات والنقاط</Link>}
   </div>
 );

 return (
 <section className="documents office-reference-frame" data-reviewing={results.length > 0}>
 <Container>
 {reviewedPage ? <OfficeHeader title="مراجعة نص المستند" trail={
   <>المستندات<OfficeTextDivider />{reviewedFileName || 'مراجعة الصفحات'}</>
 } action={
   <OfficeButton icon={ArrowLeft} className="office-prepare-case" secondary={firstBlankPage !== -1} onClick={event => {
     caseFormOpener.current = event.currentTarget;
     void prepareCase();
   }}
     aria-busy={isPreparingCase} aria-disabled={isPreparingCase}
     aria-describedby={firstBlankPage === -1 ? (preparationError ? 'document-preparation-issue' : undefined) :
       showMissingTextNotice ? 'document-review-missing-text' : 'document-review-page-text-hint'}
     disabled={firstBlankPage !== -1 || isBusy || isCheckingPreparation}>
     {!isBusy && loading === 'pending' ? 'جارٍ تجهيز البيانات…' : isCheckingPreparation ? 'جارٍ مراجعة المسودة…' : preparationLabel}
   </OfficeButton>
 }/> : <OfficeHeader title="فتح قضية أو رفع مستند" trail={<OfficeHomeTrail page="المستندات"/>}/>}
 {reviewedPage && preparationError}

 <input
 tabIndex={-1}
 type="file"
 ref={documentInputRef}
 style={{ opacity: 0, position: 'absolute', width: '1px', height: '1px', pointerEvents: 'none' }}
 accept={DOCUMENT_ACCEPT + ',' + IMAGE_ACCEPT}
 multiple
 onChange={handleFileChange}
 aria-label="اختيار صور أو ملفات PDF أو Word"
 />
 {!results.length && <button type="button" className="office-secondary mb-4" disabled={isBusy || loading === 'pending'}
   onClick={event => {
     caseFormOpener.current = event.currentTarget;
     setUseExtractedData(false);
     onOpen();
   }}>
   إدخال بيانات القضية يدويًا <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/>
 </button>}
 {!results.length && <div className="office-document-intake">
 <div className="office-panel">
 <h2>اختر المستند</h2>
 {progressNotice}
	 <div className="documents-box mt-4" id="choose-files" tabIndex={-1} ref={pickerRef} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!isBusy && loading!=='pending') void processFiles(Array.from(e.dataTransfer.files))}}><span className="office-upload-icon"><Files size={45} strokeWidth={1.65} aria-hidden/></span>
 <h3>اسحب الملف هنا</h3>
 <p>الصور أو PDF · نقطة للدفعة<br/>ملفات Word · مجانًا</p>
 <OfficeButton icon={Upload} onClick={handleDocumentClick} disabled={isBusy || loading === 'pending'}>اختيار من الجهاز</OfficeButton>
 </div>
 {!results.length && readIssueNotice}
 </div>
 <div className="office-document-guide">
 <OfficeContext icon={ListChecks} title="بعد اختيار الملف" rows={[['١　مراجعة النص','اقرأ الأسماء والتواريخ بجانب الأصل.'],['٢　حفظ في القضية','اختر ملفًا موجودًا أو افتح قضية جديدة.']]}/>
 </div></div>}
 {results.length > 0 && readIssueNotice}
 {/* Results */}
 {reviewedPage && (
 <div className="office-reader-list" ref={reviewListRef}>
 {(results.length > 1 || reviewedPage.imageUrl || isBusy) && (
   <div className="office-review-navigation">
     {results.length > 1 && (
       <div className="office-review-page office-reference-fields" role="group" aria-label="التنقل بين الصفحات">
         <OfficeButton secondary icon={ChevronRight} aria-label="الصفحة السابقة" title="الصفحة السابقة"
           disabled={currentPage === 0}
           onClick={() => moveReviewPage(-1)} />
         <select ref={reviewPagePickerRef} aria-label="الصفحة الحالية" value={currentPage}
           onChange={event => openReviewPosition({ pageIndex: Number(event.target.value), side: reviewSide })}>
           {results.map((page, index) => (
             <option key={index} value={index}>{(index + 1).toLocaleString('ar-EG')} · {reviewedDocumentName(page)}</option>
           ))}
         </select>
         <OfficeButton secondary icon={ChevronLeft} aria-label="الصفحة التالية" title="الصفحة التالية"
           disabled={currentPage === results.length - 1}
           onClick={() => moveReviewPage(1)} />
         <span className="sr-only" role="status">
           الصفحة {(currentPage + 1).toLocaleString('ar-EG')} من {results.length.toLocaleString('ar-EG')}
         </span>
       </div>
     )}
     {reviewedPage.imageUrl && (
       <div className="review-mobile-controls" role="group" aria-label="طريقة مراجعة الصفحة">
         {(['image', 'text'] as const).map(side => (
           <button key={side} type="button" aria-pressed={side === reviewSide}
             aria-controls={`document-review-${side}`}
             onClick={() => openReviewPosition({ pageIndex: currentPage, side })}>
             {side === 'image' ? 'صورة الأصل' : 'النص المستخرج'}
           </button>
         ))}
       </div>
     )}
     {progressNotice}
   </div>
 )}
 {showMissingTextNotice && (
   <div className="office-review-blocker" data-current-page={pageNeedingText === currentPage}>
     <p id="document-review-missing-text" role="status">
       الصفحة {(pageNeedingText + 1).toLocaleString('ar-EG')} بدون نص. اكتب نصها أو استبعدها قبل تجهيز بيانات القضية.
     </p>
     <OfficeButton secondary onClick={() => openReviewPosition({ pageIndex: pageNeedingText, side: 'text' }, 'text')}>
       فتح نص الصفحة
     </OfficeButton>
   </div>
 )}
 <div className="document" key={currentPage} data-side={reviewedPage.imageUrl ? reviewSide : 'text'}
   onFocusCapture={keepReviewPositionDuringRead}>
 <section id="document-review-image" className="office-panel office-document-source">
 <div className="office-panel-head"><h2><Scan size={20} strokeWidth={1.65} aria-hidden/> صورة المستند</h2><span>{(currentPage + 1).toLocaleString('ar-EG')} / {results.length.toLocaleString('ar-EG')}</span></div>
 {reviewedPage.imageUrl ? <ReviewSourceImage src={reviewedPage.imageUrl} name={reviewedFileName || 'الصفحة الأصلية'}/> : <div className="pdf-page-indicator">
 <BsFileEarmarkText/><span>{reviewedFileName || 'مستند'}{reviewedPage.pageNumber ? ' · صفحة ' + reviewedPage.pageNumber : ''}</span>
 </div>}</section>
 <section id="document-review-text" className="office-panel extracted-text">
 <div className="office-panel-head"><h2 ref={textHeadingRef} tabIndex={-1} className="office-document-text-heading">
   <PenLine size={20} strokeWidth={1.65} aria-hidden/> النص القابل للتعديل
 </h2><OfficeReader title="مراجعة نص المستند" read={() => reviewedPage.text} image={reviewedPage.imageUrl || undefined}/></div>
 <label htmlFor={`document-text-${currentPage}`}>نص الصفحة{reviewedPage.pageNumber ? ' · ' + reviewedPage.pageNumber : ''}</label>
 {currentPageNeedsText && <p id="document-review-page-text-hint">لم نجد نصًا مقروءًا في الصفحة. اكتب النص هنا، أو استبعدها وارفع صورة أوضح.</p>}
 <textarea
 id={`document-text-${currentPage}`}
 aria-describedby={currentPageNeedsText ? 'document-review-page-text-hint' : undefined}
 disabled={isPreparingCase}
 value={reviewedPage.text}
 onChange={(e) => {
 keepReviewPositionDuringRead();
 dispatch(setOcrPageText({ pageIndex: currentPage, text: e.target.value }));
 }}
 />
 <DocumentSignals text={reviewedPage.text}/>
 {currentPageNeedsText && <OfficeButton secondary className="office-review-remove-blank" disabled={isBusy || loading === 'pending'} onClick={() => {
   pendingReviewNavigation.current = results.length > 1 ? 'text' : 'upload';
   dispatch(excludeBlankOcrPage());
 }}>استبعاد الصفحة الفارغة</OfficeButton>}
 <button type="button" className="office-link office-reader-add"
   disabled={isBusy || loading === 'pending'} onClick={handleDocumentClick}>إضافة صفحة أخرى <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/></button>
 </section>
 </div>
  </div>
 )}
 {reviewedPage && <section className="office-document-notes office-reference-fields">
 <div className="office-field">
 <label htmlFor="case-notes">ملاحظات المحامي</label>
 <p id="case-notes-hint">اختياري. تُضاف الملاحظات للتحليل مع نصوص المستندات.</p>
 <textarea
 id="case-notes"
 aria-describedby="case-notes-hint"
 value={manualText}
 disabled={isPreparingCase}
 onFocus={keepReviewPositionDuringRead}
 onChange={(e) => {
   keepReviewPositionDuringRead();
   dispatch(setManualText(e.target.value));
 }}
 placeholder="أضف أي معلومات أو ملاحظات إضافية تريد تضمينها في التحليل..."
 dir="rtl"
 rows={4}
 />
 </div>
 <button type="button" className="office-link office-clear-review"
   onClick={() => setConfirmClear(true)} disabled={isBusy || loading === 'pending'}>مسح النتائج</button>
 </section>}


 <ConfirmDialog isOpen={confirmClear} onClose={() => setConfirmClear(false)} onConfirm={handleClearSession}
   title="مسح النصوص والملاحظات؟" description="سيُحذف النص المستخرج وأي تعديلات وملاحظات من شاشة المراجعة."
   confirmText="مسح النصوص والملاحظات" cancelText="الاحتفاظ بها" danger />
 {isOpen && <AddNewCaseFromOCRForm key={useExtractedData ? 'prepared' : 'manual'}
   onClose={onClose} useExtractedData={useExtractedData}
   manualPreparation={useExtractedData ? undefined : {
     text: manualText,
     label: preparationLabel,
     loading: loading === 'pending',
     checking: isCheckingPreparation,
     error: preparationError,
     onChange: value => dispatch(setManualText(value)),
     onPrepare: prepareCase,
   }}/>}
 </Container>
 </section >
 );
};

export default Documents;
