import { useReviewedText } from './useReviewedText';
import { draftWarnings } from './draftChecks';
import { useAppSelector } from '../../hooks/reduxHooks';
import { draftKey, clearSaved, renderDocument } from '../office/draftMemory';
import DraftTools from '../office/DraftTools';
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, PencilLine } from 'lucide-react';
import type { Document } from 'docx';
import { sileo } from 'sileo';
import { sanitizeHtml } from '@mohamy/shared-utils';
import { useWorkflowAutoSave } from '../../hooks/useWorkflowAutoSave';
import ConfirmDialog from '../common/ConfirmDialog';
import { OfficeButton } from '../office/OfficeUI';
import { SanitizedContentEmpty } from '../ui/SanitizedContentEmpty';
import OfficeReader from '../office/OfficeReader';
import { ReviewedDownload } from './WorkflowDraftDownload';
import { WorkflowDraftExitContext } from './workflowDraftExit';

type WorkflowDraftReviewProps = {
  run?: string | number;
  title: string;
  name: string;
  caseId?: string;
  html: string;
  lastSavedAt?: string | null;
  onSave?: (html: string) => Promise<void>;
  buildDocument?: (text: string) => Document;
  previousStage?: { label: string; onBack: () => void };
};

export default function WorkflowDraftReview({
  run, title, name, caseId, html, lastSavedAt, onSave, buildDocument, previousStage,
}: WorkflowDraftReviewProps) {
  const owner = useAppSelector(s => s.auth?.user?.userId);
  const memory = draftKey(owner,caseId,run,name);
  const editor = useRef<HTMLDivElement>(null);
  const emptyHintId = useId();
  const hasEdited = useRef(false);
  const [text, setText] = useState('');
  const reviewed = useReviewedText(text, !onSave && run == null);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const draftExit = useContext(WorkflowDraftExitContext);
  const [pendingExit, setPendingExit] = useState<{ leave: () => void } | null>(null);
  const { debouncedSave, flush, cancel, isSaving } = useWorkflowAutoSave({
    mode: 'immediate',
    onSave: async payload => {
      if (typeof payload !== 'string' || !onSave) return;
      try {
        await onSave(payload);
        clearSaved(memory,payload);
        setSaveFailed(false);
      } catch (error) {
        setSaveFailed(true);
        throw error;
      }
    },
  });

  useLayoutEffect(() => {
    if (!draftExit || (!isSaving && !saveFailed)) return;
    return draftExit.register(leave => {
      if (!isSaving) setPendingExit({ leave });
    });
  }, [draftExit, isSaving, saveFailed]);

  useLayoutEffect(() => {
    if (!editor.current || hasEdited.current) return;
    const source = typeof html === 'string' ? html : '';
    editor.current.innerHTML = renderDocument(source.replace(/\{\{([^}]+)\}\}/g, '<span class="office-draft-placeholder">{{$1}}</span>'));
    const draftText = editor.current.innerText;
    if (!draftText.trim()) editor.current.innerHTML = '';
    setText(draftText);
  }, [html]);

  const copyDraft = async () => {
    try {
      await navigator.clipboard.writeText(reviewed.text);
      setCopiedText(reviewed.text);
    } catch {
      sileo.error({ title: 'تعذّر النسخ. يمكنك تنزيل ملف Word.' });
    }
  };

  const savedTime = lastSavedAt && new Date(lastSavedAt).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
  const warnings = draftWarnings(reviewed.text);
  const hasText = Boolean(text.trim());
  const copied = copiedText === reviewed.text;
  const copyLabel = onSave ? 'نسخ المسودة' : 'نسخ النسخة';

  return (
    <section className="office-workflow-draft">
      {hasText && reviewed.preview}
      {warnings.map(warning => <p key={warning} className="stage-warning" role="alert">{warning}</p>)}
      {onSave && /\.{4,}/.test(text) && <p>راجع الفراغات المنقطة قبل تقديم المسودة.</p>}
      {(hasText || previousStage) && (
        <div className="office-draft-actions" role="group" aria-label={onSave ? 'إجراءات المسودة' : 'إجراءات النسخة المحفوظة'}>
          {hasText && <>
            <ReviewedDownload reviewed={reviewed} name={name} caseId={caseId} buildDocument={buildDocument}
              label={warnings.length ? 'تنزيل مسودة تحتاج مراجعة Word' : onSave ? undefined : 'تنزيل النسخة Word'} />
            <OfficeButton disabled={reviewed.locked} secondary icon={copied ? Check : Copy} onClick={() => void copyDraft()}>
              {copied ? 'تم النسخ' : copyLabel}
            </OfficeButton>
          </>}
          {previousStage && (
            <OfficeButton secondary icon={ArrowRight} className="office-draft-back" disabled={isSaving}
              onClick={previousStage.onBack}>
              {previousStage.label}
            </OfficeButton>
          )}
        </div>
      )}
      <section className="office-panel">
        <header className="office-panel-head">
          <div className="office-draft-heading">
            <h2>{title}</h2>
            <span className="office-draft-status" role="status">
              {onSave ? (isSaving ? 'جارٍ الحفظ…' : saveFailed ? 'تعذّر الحفظ' : savedTime ? `آخر حفظ ${savedTime}` : 'مسودة قابلة للتعديل') : 'عرض فقط'}
            </span>
          </div>
          {onSave && <button type="button" className="office-link office-draft-edit" onClick={() => editor.current?.focus()}>
            <PencilLine size={17} aria-hidden /> تعديل النص
          </button>}
          {hasText && <OfficeReader title={title} read={() => reviewed.text}/>}
        </header>
        <DraftTools key={memory} editor={editor} memory={memory} editable={!!onSave} printLocked={reviewed.locked} printText={text !== reviewed.text ? reviewed.text : undefined} />
        {onSave && saveFailed && (
          <div className="office-draft-save-error">
            <p>تعديلاتك موجودة في المسودة. جرّب الحفظ مرة تانية.</p>
            <OfficeButton secondary disabled={isSaving} onClick={() => void flush()}>إعادة محاولة الحفظ</OfficeButton>
          </div>
        )}
        {!hasText && (onSave ? (
          <p className="office-draft-empty" id={emptyHintId}>المسودة فارغة. اكتب النص في المساحة بالأسفل.</p>
        ) : <SanitizedContentEmpty />)}
        <div
          ref={editor}
          className="office-draft-editor"
          data-empty={!hasText}
          dir="rtl"
          role={onSave ? 'textbox' : undefined}
          aria-label={onSave ? 'نص المسودة' : undefined}
          aria-multiline={onSave ? true : undefined}
          aria-describedby={onSave && !hasText ? emptyHintId : undefined}
          contentEditable={onSave ? 'plaintext-only' : false}
          spellCheck={false}
          onInput={onSave ? (event) => {
            hasEdited.current = true;
            setText(event.currentTarget.innerText);
            debouncedSave(sanitizeHtml(event.currentTarget.innerHTML));
          } : undefined}
        />
      </section>
      {pendingExit && (
        <ConfirmDialog isOpen danger onClose={() => setPendingExit(null)} onConfirm={() => { cancel(); pendingExit.leave(); }}
          title="تعديلات غير محفوظة" description="تعذّر الحفظ. لو سبت المسودة دلوقتي، آخر تعديلاتك هتضيع."
          confirmText="الرجوع بدون حفظ" cancelText="استكمال التعديل" />
      )}
    </section>
  );
}
