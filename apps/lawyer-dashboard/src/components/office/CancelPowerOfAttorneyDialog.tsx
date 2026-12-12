import { useId, useRef, useState, type FormEvent } from 'react';
import FormModal from '../ui/form/FormModal';
import { OfficeButton } from './OfficeUI';
import { poaCancellationReasons } from './poaCancellationReasons';
import './CancelPowerOfAttorneyDialog.css';

type Props = {
  target: { serialNumber: number; title: string; number: string };
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
};

export default function CancelPowerOfAttorneyDialog({ target, onClose, onConfirm }: Props) {
  const groupName = useId();
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle');
  const submitting = useRef(false);
  const pending = status === 'pending';

  function close() {
    if (!submitting.current) onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason || submitting.current) return;
    submitting.current = true;
    setStatus('pending');
    try {
      await onConfirm(reason);
      onClose();
    } catch {
      setStatus('failed');
    } finally {
      submitting.current = false;
    }
  }

  return (
    <FormModal isOpen onClose={close} isDismissable={!pending} appearance="office"
      title={`إلغاء التوكيل رقم ${target.serialNumber.toLocaleString('ar-EG')}`}>
      <form className="office-save-facts poa-cancel-form" dir="rtl" onSubmit={submit} aria-busy={pending}>
        <p className="poa-cancel-reference">{target.title} · <bdi>{target.number}</bdi></p>
        <fieldset disabled={pending} className="office-save-options">
          <legend>سبب الإلغاء</legend>
          {poaCancellationReasons.map(option => (
            <div className="office-save-option" key={option.key} data-selected={reason === option.key}>
              <label>
                <input type="radio" name={groupName} value={option.key} checked={reason === option.key}
                  onChange={event => setReason(event.target.value)} />
                {option.label}
              </label>
            </div>
          ))}
        </fieldset>
        {status === 'failed' && <p className="poa-cancel-error" role="alert">تعذّر إلغاء التوكيل. حاول مرة أخرى.</p>}
        <div className="office-save-actions">
          <OfficeButton type="submit" danger disabled={!reason || pending}>
            {pending ? 'جارٍ إلغاء التوكيل…' : 'إلغاء التوكيل'}
          </OfficeButton>
          <OfficeButton secondary onClick={close} disabled={pending}>تراجع</OfficeButton>
        </div>
      </form>
    </FormModal>
  );
}
