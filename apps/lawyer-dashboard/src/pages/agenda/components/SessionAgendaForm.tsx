import { appointmentInstant } from '../agendaDates';
import { useEffect, useImperativeHandle, useState } from 'react';
import { useForm, useWatch, type SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { sileo } from 'sileo';
import { sessionSchema, type SessionFormData } from '../validations';
import { SESSION_TYPES, COURT_NAMES, POSTPONEMENT_REASONS, type AgendaItem } from '../../../types/agenda';
import { useAppDispatch } from '../../../hooks/reduxHooks';
import { OfficeButton } from '../../../components/office/OfficeUI';
import thunkCreateAgendaItem from '../../../redux/agenda/thunk/thunkCreateAgendaItem';
import thunkUpdateAgendaItem from '../../../redux/agenda/thunk/thunkUpdateAgendaItem';
import { toAgendaDateTimeLocal, withSavedOption, type AgendaDraftProps } from '../agendaFormValues';
import { AgendaCommonFields, AgendaField, AgendaFormActions } from './AgendaFormFields';

type Props = AgendaDraftProps<SessionFormData> & {
  caseId: string;
  previousSessions: AgendaItem[];
  onCancel: () => void;
  onSaved: (startDate: string) => void;
  defaultDate?: string;
  defaultEndDate?: string;
  initialItem?: AgendaItem | null;
};

export default function SessionAgendaForm({ caseId, previousSessions, onCancel, onSaved, defaultDate, defaultEndDate, initialItem, draft, ref }: Props) {
  const dispatch = useAppDispatch();
  const initialSession = initialItem?.type === 'Session' ? initialItem : null;
  const [failed, setFailed] = useState(false);
  const [showPrevious, setShowPrevious] = useState(Boolean(
    initialSession?.previousSessionId || initialSession?.previousDecision || draft?.previousSessionId || draft?.previousDecision,
  ));
  const { register, control, setValue, getValues, clearErrors, handleSubmit, formState: { errors, isSubmitting } } =
    useForm<SessionFormData>({
      mode: 'onChange',
      resolver: zodResolver(sessionSchema),
      defaultValues: {
        type: 'Session',
        title: initialSession?.title ?? '',
        status: initialSession?.status ?? 'Scheduled',
        date: initialSession ? toAgendaDateTimeLocal(initialSession.date) : defaultDate ?? '',
        endDate: initialSession ? toAgendaDateTimeLocal(initialSession.endDate) : defaultEndDate ?? '',
        sessionType: initialSession?.sessionType ?? '',
        courtName: initialSession?.courtName ?? '',
        previousSessionId: initialSession?.previousSessionId ?? null,
        postponementReason: initialSession?.postponementReason ?? null,
        previousDecision: initialSession?.previousDecision ?? null,
        assignedLawyerId: initialSession?.assignedLawyerId ?? null,
        ...draft,
      },
    });
  useImperativeHandle(ref, () => ({ getDraft: getValues }), [getValues]);

  const status = useWatch({ control, name: 'status' });
  const previousSessionId = useWatch({ control, name: 'previousSessionId' });
  const sessionOptions = previousSessions.filter(item => item.type === 'Session' && item.id !== initialSession?.id);
  const previousSessionAvailable = sessionOptions.some(item => item.id === previousSessionId);
  const savedPreviousSession = initialSession?.previousSessionId;
  const missingSavedSession = Boolean(savedPreviousSession && savedPreviousSession === previousSessionId && !previousSessionAvailable);

  useEffect(() => {
    if (!previousSessionId || previousSessionAvailable || previousSessionId === savedPreviousSession) return;
    setValue('previousSessionId', null);
    setValue('postponementReason', null);
    clearErrors('postponementReason');
  }, [previousSessionId, previousSessionAvailable, savedPreviousSession, setValue, clearErrors]);

  const onSubmit: SubmitHandler<SessionFormData> = async (data) => {
    setFailed(false);
    const item = {
      ...data,
      date: appointmentInstant(data.date),
      endDate: data.endDate ? appointmentInstant(data.endDate) : null,
      caseId,
    };

    try {
      if (initialSession) {
        await dispatch(thunkUpdateAgendaItem({ id: initialSession.id, item })).unwrap();
      } else {
        await dispatch(thunkCreateAgendaItem({ item })).unwrap();
      }
      sileo.success({ title: initialSession ? 'تم تعديل الجلسة' : 'تم إضافة الجلسة' });
      onSaved(item.date);
    } catch {
      setFailed(true);
    }
  };

  return (
    <form className="office-save-facts office-reference-fields agenda-edit-form" onSubmit={handleSubmit(onSubmit, issues => {
      if (issues.postponementReason) setShowPrevious(true);
    })} dir="rtl" noValidate>
      <fieldset disabled={isSubmitting}>
        <AgendaCommonFields title="عنوان الجلسة" errors={errors} fields={{
          title: register('title'),
          date: register('date'),
          endDate: register('endDate'),
          status: register('status'),
        }} />
        {status !== initialSession?.status && (status === 'Completed' || status === 'Postponed') &&
          <p role="status">متابعة المكتب · {status === 'Completed' ? 'متابعة قرار الجلسة' : 'تأكيد موعد التأجيل'} بعد الحفظ.</p>}
        <div className="agenda-form-pair">
          <AgendaField label="نوع الجلسة" error={errors.sessionType?.message}>
            {attributes => (
              <select {...attributes} {...register('sessionType')}>
                <option value="">اختر نوع الجلسة</option>
                {withSavedOption(SESSION_TYPES, initialSession?.sessionType).map(type => <option key={type}>{type}</option>)}
              </select>
            )}
          </AgendaField>
          <AgendaField label="اسم المحكمة" error={errors.courtName?.message}>
            {attributes => (
              <select {...attributes} {...register('courtName')}>
                <option value="">اختر المحكمة</option>
                {withSavedOption(COURT_NAMES, initialSession?.courtName).map(court => <option key={court}>{court}</option>)}
              </select>
            )}
          </AgendaField>
        </div>

        <OfficeButton secondary onClick={() => setShowPrevious(open => !open)} aria-expanded={showPrevious}>
          تفاصيل الجلسة السابقة
        </OfficeButton>
        {showPrevious && (
          <div className="agenda-previous-session">
            {(sessionOptions.length > 0 || missingSavedSession) && (
              <AgendaField label="الجلسة السابقة (اختياري)">
                {attributes => (
                  <select {...attributes} {...register('previousSessionId', {
                    setValueAs: value => value || null,
                    onChange: () => {
                      setValue('postponementReason', null);
                      clearErrors('postponementReason');
                    },
                  })}>
                    <option value="">اختر جلسة سابقة</option>
                    {missingSavedSession && <option value={savedPreviousSession ?? ''}>الجلسة المرتبطة بالموعد</option>}
                    {sessionOptions.map(item => (
                      <option key={item.id} value={item.id}>{item.title} · {new Date(item.date).toLocaleDateString('ar-EG', {timeZone:'Africa/Cairo'})}</option>
                    ))}
                  </select>
                )}
              </AgendaField>
            )}
            {previousSessionId && (
              <AgendaField label="سبب التأجيل" error={errors.postponementReason?.message}>
                {attributes => (
                  <select {...attributes} {...register('postponementReason', { setValueAs: value => value || null })}>
                    <option value="">اختر سبب التأجيل</option>
                    {withSavedOption(POSTPONEMENT_REASONS, initialSession?.postponementReason).map(reason => <option key={reason}>{reason}</option>)}
                  </select>
                )}
              </AgendaField>
            )}
            <AgendaField label="قرار الجلسة السابقة (اختياري)">
              {attributes => <input {...attributes} {...register('previousDecision', { setValueAs: (value: string | null) => value?.trim() || null })} />}
            </AgendaField>
          </div>
        )}
      </fieldset>
      <AgendaFormActions failed={failed} isSubmitting={isSubmitting} submitLabel={initialSession ? 'حفظ التعديل' : 'إضافة الجلسة'} onCancel={onCancel} />
    </form>
  );
}
