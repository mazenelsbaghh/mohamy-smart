import { LoaderCircle } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { OfficeButton } from '../office/OfficeUI';
import FormModal from '../ui/form/FormModal';

type ConfirmDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description?: string;
  errorMessage?: string;
  confirmText?: string;
  cancelText?: string;
  autoFocusCancel?: boolean;
  danger?: boolean;
  isLoading?: boolean;
};

export default function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  errorMessage,
  confirmText = 'تأكيد',
  cancelText = 'إلغاء',
  danger = false,
  autoFocusCancel = danger,
  isLoading = false,
}: ConfirmDialogProps) {
  const descriptionId = useId();
  const confirmationInProgress = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationError, setConfirmationError] = useState('');
  const busy = isLoading || submitting;
  const error = errorMessage || confirmationError;
  const focusCancel = useCallback((button: HTMLButtonElement | null) => {
    if (!isOpen || !button) return;
    // A confirmation can open over another dialog whose focus scope is still active during mount.
    const frame = requestAnimationFrame(() => {
      if (button.isConnected && !button.disabled) button.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  const close = () => {
    if (confirmationInProgress.current || isLoading) return;
    setConfirmationError('');
    onClose();
  };

  const confirm = async () => {
    if (confirmationInProgress.current || isLoading) return;
    confirmationInProgress.current = true;
    setConfirmationError('');
    setSubmitting(true);
    try {
      await onConfirm();
    } catch (failure) {
      const message = typeof failure === 'string' ? failure : failure instanceof Error ? failure.message : '';
      setConfirmationError(message.trim() || 'تعذّر تنفيذ الإجراء. حاول مرة أخرى.');
    } finally {
      confirmationInProgress.current = false;
      setSubmitting(false);
    }
  };

  return (
    <FormModal isOpen={isOpen} onClose={close} isDismissable={!busy} appearance="office" title={title}
      aria-describedby={description ? descriptionId : undefined}>
      <div className="office-save-facts" dir="rtl" aria-busy={busy}>
        {description && <p id={descriptionId} className="office-confirm-description">{description}</p>}
        {error && <p className="office-confirm-error" role="alert">{error}</p>}
        <div className="office-save-actions">
          <OfficeButton danger={danger} disabled={busy} onClick={() => void confirm()}>
            {busy && <LoaderCircle size={17} className="motion-safe:animate-spin" aria-hidden />}
            {confirmText}
          </OfficeButton>
          <OfficeButton secondary disabled={busy} ref={autoFocusCancel ? focusCancel : undefined} onClick={close}>
            {cancelText}
          </OfficeButton>
        </div>
      </div>
    </FormModal>
  );
}
