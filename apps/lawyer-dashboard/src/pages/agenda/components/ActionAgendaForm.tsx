import { appointmentInstant } from '../agendaDates';
import { useImperativeHandle, useState } from 'react';
import { useForm, useWatch, type SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { sileo } from 'sileo';
import { actionSchema, type ActionFormData } from '../validations';
import { ACTION_TYPES, EXECUTION_DETAILS, INSPECTION_DETAILS, type AgendaItem } from '../../../types/agenda';
import { useAppDispatch } from '../../../hooks/reduxHooks';
import thunkCreateAgendaItem from '../../../redux/agenda/thunk/thunkCreateAgendaItem';
import thunkUpdateAgendaItem from '../../../redux/agenda/thunk/thunkUpdateAgendaItem';
import { toAgendaDateTimeLocal, withSavedOption, type AgendaDraftProps } from '../agendaFormValues';
import { AgendaCommonFields, AgendaField, AgendaFormActions } from './AgendaFormFields';

type Props = AgendaDraftProps<ActionFormData> & {
  caseId: string;
  onCancel: () => void;
  onSaved: (startDate: string) => void;
  defaultDate?: string;
  defaultEndDate?: string;
  initialItem?: AgendaItem | null;
};

export default function ActionAgendaForm({ caseId, onCancel, onSaved, defaultDate, defaultEndDate, initialItem, draft, ref }: Props) {
  const dispatch = useAppDispatch();
  const initialAction = initialItem?.type === 'Action' ? initialItem : null;
  const [failed, setFailed] = useState(false);
  const { register, handleSubmit, control, setValue, getValues, clearErrors, formState: { errors, isSubmitting } } =
    useForm<ActionFormData>({
      mode: 'onChange',
      resolver: zodResolver(actionSchema),
      defaultValues: {
        type: 'Action',
        title: initialAction?.title ?? '',
        status: initialAction?.status ?? 'Scheduled',
        date: initialAction ? toAgendaDateTimeLocal(initialAction.date) : defaultDate ?? '',
        endDate: initialAction ? toAgendaDateTimeLocal(initialAction.endDate) : defaultEndDate ?? '',
        actionType: initialAction?.actionType ?? 'Inspection',
        executionDetails: initialAction?.executionDetails ?? '',
        location: initialAction?.location ?? '',
        ...draft,
      },
    });
  useImperativeHandle(ref, () => ({ getDraft: getValues }), [getValues]);

  const actionType = useWatch({ control, name: 'actionType' });
  const detailOptions = withSavedOption(
    actionType === 'Inspection' ? INSPECTION_DETAILS : EXECUTION_DETAILS,
    initialAction?.actionType === actionType ? initialAction?.executionDetails : undefined,
  );

  const onSubmit: SubmitHandler<ActionFormData> = async (data) => {
    setFailed(false);
    const item = {
      ...data,
      date: appointmentInstant(data.date),
      endDate: data.endDate ? appointmentInstant(data.endDate) : null,
      caseId,
    };

    try {
      if (initialAction) {
        await dispatch(thunkUpdateAgendaItem({ id: initialAction.id, item })).unwrap();
      } else {
        await dispatch(thunkCreateAgendaItem({ item })).unwrap();
      }
      sileo.success({ title: initialAction ? 'تم تعديل الإجراء' : 'تم إضافة الإجراء' });
      onSaved(item.date);
    } catch {
      setFailed(true);
    }
  };

  return (
    <form className="office-save-facts office-reference-fields agenda-edit-form" onSubmit={handleSubmit(onSubmit)} dir="rtl" noValidate>
      <fieldset disabled={isSubmitting}>
        <AgendaCommonFields title="عنوان الإجراء" errors={errors} fields={{
          title: register('title'),
          date: register('date'),
          endDate: register('endDate'),
          status: register('status'),
        }} />
        <div className="agenda-form-pair">
          <AgendaField label="نوع الإجراء" error={errors.actionType?.message}>
            {attributes => (
              <select {...attributes} {...register('actionType', {
                onChange: () => {
                  setValue('executionDetails', '');
                  clearErrors('executionDetails');
                },
              })}>
                {ACTION_TYPES.map(type => <option key={type.key} value={type.key}>{type.label}</option>)}
              </select>
            )}
          </AgendaField>
          <AgendaField label="تفاصيل الإجراء" error={errors.executionDetails?.message}>
            {attributes => (
              <select {...attributes} {...register('executionDetails')}>
                <option value="">اختر التفاصيل</option>
                {detailOptions.map(detail => <option key={detail} value={detail}>{detail}</option>)}
              </select>
            )}
          </AgendaField>
        </div>
        <AgendaField label="الموقع (اختياري)">
          {attributes => <input {...attributes} {...register('location', { setValueAs: (value: string | null) => value?.trim() || null })} />}
        </AgendaField>
      </fieldset>
      <AgendaFormActions failed={failed} isSubmitting={isSubmitting} submitLabel={initialAction ? 'حفظ التعديل' : 'إضافة الإجراء'} onCancel={onCancel} />
    </form>
  );
}
