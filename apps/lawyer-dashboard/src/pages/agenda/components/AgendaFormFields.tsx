import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { OfficeButton } from '../../../components/office/OfficeUI';
import { AGENDA_STATUS_OPTIONS } from '../../../types/agenda';

type FieldAttributes = Pick<InputHTMLAttributes<HTMLInputElement>, 'id' | 'aria-invalid' | 'aria-describedby'>;

export function AgendaField({ label, error, children }: {
  label: string;
  error?: string;
  children: (attributes: FieldAttributes) => ReactNode;
}) {
  const id = useId();
  const errorId = error ? id + '-error' : undefined;

  return (
    <div className="office-field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': errorId })}
      {error && <p id={errorId} className="agenda-form-error" role="alert">{error}</p>}
    </div>
  );
}

type CommonField = 'title' | 'date' | 'endDate' | 'status';

export function AgendaCommonFields({ title, fields, errors }: {
  title: string;
  fields: Record<CommonField, UseFormRegisterReturn>;
  errors: Partial<Record<CommonField, { message?: string }>>;
}) {
  return (
    <>
      <AgendaField label={title} error={errors.title?.message}>
        {attributes => <input {...attributes} {...fields.title} />}
      </AgendaField>
      <div className="agenda-form-pair">
        <AgendaField label="البداية" error={errors.date?.message}>
          {attributes => <input type="datetime-local" {...attributes} {...fields.date} />}
        </AgendaField>
        <AgendaField label="النهاية (اختياري)" error={errors.endDate?.message}>
          {attributes => <input type="datetime-local" {...attributes} {...fields.endDate} />}
        </AgendaField>
      </div>
      <AgendaField label="الحالة" error={errors.status?.message}>
        {attributes => (
          <select {...attributes} {...fields.status}>
            {AGENDA_STATUS_OPTIONS.map(status => <option key={status.key} value={status.key}>{status.label}</option>)}
          </select>
        )}
      </AgendaField>
    </>
  );
}

export function AgendaFormActions({ isSubmitting, submitLabel, failed, onCancel }: {
  isSubmitting: boolean;
  submitLabel: string;
  failed: boolean;
  onCancel: () => void;
}) {
  return (
    <>
      {failed && <p className="agenda-form-error" role="alert">تعذّر حفظ الموعد. البيانات لسه موجودة، جرّب الحفظ مرة تانية.</p>}
      <div className="office-save-actions">
        <OfficeButton type="submit" disabled={isSubmitting}>{isSubmitting ? 'جارٍ الحفظ…' : submitLabel}</OfficeButton>
        <OfficeButton secondary disabled={isSubmitting} onClick={onCancel}>إلغاء</OfficeButton>
      </div>
    </>
  );
}
