import type { CaseDocument, useCaseDocuments } from './useCaseDocuments';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, FileText, Upload } from 'lucide-react';
import { axiosErrorHandler } from '@mohamy/shared-api';
import api from '../../../APIs/api';
import { OfficeButton, OfficeTabs } from '../../../components/office/OfficeUI';
import DocumentImageViewer from '../../../components/office/DocumentImageViewer';
import FormModal from '../../../components/ui/form/FormModal';

function documentLabel(doc: CaseDocument) {
  const name = { image: 'صورة', 'pdf-page': 'PDF', pdf: 'PDF', word: 'Word' }[doc.fileType] ?? 'مستند';
  if (doc.pageNumber && (doc.totalPages ?? 0) > 1) {
    return name + ' · صفحة ' + doc.pageNumber.toLocaleString('ar-EG') + ' من ' + doc.totalPages?.toLocaleString('ar-EG');
  }
  return doc.fileType === 'image' || doc.fileType === 'pdf-page' ? name + ' · صفحة واحدة' : name;
}

export function CaseDocumentRow({ doc, onOpen }: { doc: CaseDocument; onOpen: (doc: CaseDocument, trigger: HTMLButtonElement) => void }) {
  return (
    <button type="button" className="office-record-row office-document-row" aria-haspopup="dialog"
      onClick={event => onOpen(doc, event.currentTarget)}>
      <span className="office-record-icon"><FileText size={20} strokeWidth={1.65} aria-hidden/></span>
      <span><b>{doc.title}</b><small>{documentLabel(doc)}</small></span>
    </button>
  );
}

export default function CaseDocuments({ caseId, library, focusOnOpen, onPageChange, onAttached, onOpen }: {
  caseId: string;
  library: ReturnType<typeof useCaseDocuments>;
  focusOnOpen: boolean;
  onPageChange: (page: number) => void;
  onAttached: () => void;
  onOpen: (doc: CaseDocument, trigger: HTMLButtonElement) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const mounted = useRef(false);
  const uploadPending = useRef(false);
  const afterUpload = useRef(onAttached);

  useLayoutEffect(() => {
    // The active tab may change while an upload is in flight.
    afterUpload.current = onAttached;
  }, [onAttached]);

  const focusHeading = useCallback(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, []);

  useLayoutEffect(() => {
    if (!focusOnOpen) return;
    const frame = requestAnimationFrame(focusHeading);
    return () => cancelAnimationFrame(frame);
  }, [focusOnOpen, focusHeading]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const openPage = (page: number) => {
    focusHeading();
    onPageChange(page);
  };

  async function attach(file: File) {
    if (uploadPending.current) return;
    if (file.size > 20 * 1024 * 1024) {
      setPendingFile(null);
      setProblem('حجم المستند المسموح به حتى ٢٠ م.ب.');
      return;
    }
    uploadPending.current = true;
    setPendingFile(file);
    setUploading(true);
    setProblem('');
    try {
      const data = new FormData();
      data.append('file', file);
      await api.post('/Documents/case/' + caseId, data);
      if (mounted.current) {
        setPendingFile(null);
        afterUpload.current();
      }
    } catch (error) {
      if (mounted.current) setProblem(axiosErrorHandler(error));
    } finally {
      uploadPending.current = false;
      if (mounted.current) setUploading(false);
    }
  }

  return (
    <section className="office-panel office-case-documents">
      <div className="office-panel-head">
        <h2 ref={heading} tabIndex={-1}>مستندات القضية</h2>
        <OfficeButton secondary icon={Upload} disabled={uploading} onClick={() => picker.current?.click()}>
          {uploading ? 'جارٍ إرفاق المستند…' : 'إرفاق مستند'}
        </OfficeButton>
        <input ref={picker} type="file" hidden accept=".pdf,.docx,.png,.jpg,.jpeg"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void attach(file);
          }}/>
      </div>
      {problem && <p role="alert">{problem} {pendingFile && <button type="button" className="office-link"
        onClick={() => void attach(pendingFile)}>إعادة رفع المستند</button>}</p>}
      {library.loading && <p role="status">جارٍ تحميل المستندات…</p>}
      {library.failure && <button type="button" className="office-link"
        onClick={() => { focusHeading(); library.refresh(); }}>تعذّر تحميل المستندات. إعادة المحاولة</button>}
      {!library.loading && !library.failure && !library.documents.length && <p>لا توجد مستندات مرفقة بالقضية.</p>}
      {library.documents.map(doc => <CaseDocumentRow key={doc.documentId} doc={doc} onOpen={onOpen}/>)}
      {library.totalPages > 1 && <nav className="office-list-line office-case-document-pages" aria-label="صفحات المستندات">
        <OfficeButton secondary disabled={library.page <= 1 || uploading} onClick={() => openPage(library.page - 1)}>السابق</OfficeButton>
        <span aria-live="polite">صفحة {library.page.toLocaleString('ar-EG')} من {library.totalPages.toLocaleString('ar-EG')}</span>
        <OfficeButton secondary icon={ArrowLeft} disabled={library.page >= library.totalPages || uploading}
          onClick={() => openPage(library.page + 1)}>التالي</OfficeButton>
      </nav>}
    </section>
  );
}

function ReviewedDocumentText({ contentPath, visible }: { contentPath: string; visible: boolean }) {
  const [reviewedText, setReviewedText] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible || reviewedText !== undefined || failed) return;
    const request = new AbortController();
    void api.get<string>(contentPath, { params: { format: 'text' }, responseType: 'text', signal: request.signal })
      .then(({ data: text }) => { if (!request.signal.aborted) setReviewedText(text); })
      .catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [contentPath, visible, reviewedText, failed]);

  return (
    <div className="office-document-preview" hidden={!visible}>
      {failed ? <button type="button" className="office-link" onClick={() => setFailed(false)}>
        تعذّر فتح النص المراجع. إعادة المحاولة
      </button> : reviewedText === undefined ? <p role="status">جارٍ فتح النص المراجع…</p> :
        <p className="office-reviewed-document-text" dir="auto">{reviewedText}</p>}
    </div>
  );
}

export function CaseDocumentPreview({ doc, onClose }: { doc: CaseDocument; onClose: () => void }) {
  const [content, setContent] = useState<{ url: string; type: string; text?: string }>();
  const [failure, setFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showReviewedText, setShowReviewedText] = useState(false);
  const hasReviewedText = doc.hasFile && Boolean(doc.extractedTextSnippet);
  const contentPath = '/Documents/' + doc.documentId + '/content';
  useEffect(() => {
    const request = new AbortController();
    let url = '';
    api.get<Blob>(contentPath, { responseType: 'blob', signal: request.signal })
      .then(async ({ data }) => {
        const type = data.type;
        const text = type.startsWith('text/plain') ? await data.text() : undefined;
        if (request.signal.aborted) return;
        url = URL.createObjectURL(data);
        setContent({ url, type, text });
      }).catch(() => { if (!request.signal.aborted) setFailure(true); });
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [contentPath, attempt]);

  const baseName = doc.title.replace(/\.[^.]+$/, '');
  const downloadName = content?.text !== undefined ? baseName + '.txt' :
    doc.sourceType === 'ocr' ? baseName + (doc.pageNumber ? '-' + doc.pageNumber : '') + '.jpg' : doc.title;
  const isImage = content ? content.type.startsWith('image/') : doc.fileType === 'image' || doc.fileType === 'pdf-page';

  return (
    <FormModal isOpen onClose={onClose} appearance="office" size="4xl"
      title={isImage ? 'صورة المستند' : doc.title} subtitle={isImage ? doc.title : undefined}
      className={isImage ? 'office-image-preview-dialog' : undefined}>
      {hasReviewedText && <div className="office-document-preview-tabs" dir="rtl">
        <OfficeTabs labels={[isImage ? 'الصورة' : 'المستند', 'النص المراجع']}
          active={showReviewedText ? 1 : 0} onChange={index => setShowReviewedText(index === 1)}/>
      </div>}
      <div className={isImage ? 'office-image-preview-content' : 'office-document-preview'} hidden={showReviewedText}>
        {!content && !failure && <p role="status">جارٍ فتح المستند…</p>}
        {failure && <button type="button" className="office-link" onClick={() => {
          setFailure(false); setAttempt(value => value + 1);
        }}>تعذّر فتح المستند. إعادة المحاولة</button>}
        {content?.type.startsWith('image/') && <DocumentImageViewer src={content.url} name={doc.title}/>}
        {content?.type === 'application/pdf' && <iframe title={doc.title} src={content.url}/>}
        {content?.text !== undefined && <p className="office-reviewed-document-text" dir="auto">{content.text}</p>}
        {content && <a className="office-secondary" href={content.url}
          download={downloadName}>
          <Download size={17} aria-hidden/> تنزيل المستند
        </a>}
      </div>
      {hasReviewedText && <ReviewedDocumentText contentPath={contentPath} visible={showReviewedText}/>}
    </FormModal>
  );
}
