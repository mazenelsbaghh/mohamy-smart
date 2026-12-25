import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useSearchParams } from 'react-router-dom';
import { followUpLabel } from '../../components/office/followUpLabel';
import { FollowUpDate } from '../../components/office/FollowUpDate';
import { useOfficeReminders } from '../../hooks/useOfficeReminders';
import { OfficeButton, OfficeContext, OfficeHeader, OfficeSearch, OfficeTabs } from '../../components/office/OfficeUI';
import { ArrowLeft, Save, Stamp } from 'lucide-react';
import { OfficeRecordPicker, type OfficeOption } from '../../components/forms/OfficeRecordPicker';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { format, parseISO } from 'date-fns';
import { CustomInput, Container } from '@mohamy/shared-ui';
import { Select, SelectItem } from '@heroui/react';
import { MdOutlineAssignmentInd } from 'react-icons/md';
import { sileo } from 'sileo';
import api from '../../APIs/api';
import usePageTitle from '../../hooks/usePageTitle';
import '../../components/office/OfficeRecordTable.css';
import './PowerOfAttorneysPage.css';
import './LegalLibrary.css';
import FormModal from '../../components/ui/form/FormModal';
import CancelPowerOfAttorneyDialog from '../../components/office/CancelPowerOfAttorneyDialog';
import { poaCancellationReasonLabel } from '../../components/office/poaCancellationReasons';
import { normalizeCaseSearchText } from '../cases/caseSearch';

type PowerOfAttorney = {
 id: string;
 clientId?: string | null;
 clientName?: string | null;
 serialNumber: number;
 number: string;
 title: string;
 issuingAuthority: string;
 issueDate: string;
 poaType: string;
 isCanceled: boolean;
 cancellationDate?: string | null;
 cancellationReason?: string | null;
 createdAt?: string;
};

type ApiResult<T> = { data?: T; succeeded?: boolean };

const schema = z.object({
 clientId: z.string().optional(),
 poaType: z.string().min(1, 'نوع التوكيل مطلوب'),
 number: z.string().min(1, 'رقم التوكيل مطلوب'),
 title: z.string().min(1, 'عنوان التوكيل مطلوب'),
 issuingAuthority: z.string().min(1, 'جهة الإصدار مطلوبة'),
 issueDate: z.string().min(1, 'تاريخ الإصدار مطلوب'),
}).refine(fields => fields.poaType !== 'specific' || !!fields.clientId, { path: ['clientId'], message: 'اختر الموكل للتوكيل الخاص' });

type FormData = z.infer<typeof schema>;

const unwrapData = <T,>(payload: T | ApiResult<T>): T => {
 if (payload && typeof payload === 'object' && 'data' in payload) {
  return (payload as ApiResult<T>).data as T;
 }
 return payload as T;
};

const unwrapList = <T,>(payload: T[] | ApiResult<T[]>): T[] => {
 const data = unwrapData<T[]>(payload);
 return Array.isArray(data) ? data : [];
};

const POA_TYPES = [
 { key: 'general', label: 'عام (لي)' },
 { key: 'specific', label: 'خاص (لموكل)' },
] as const;

const PowerOfAttorneysPage = () => {
 usePageTitle('توكيلاتي');
 const reminders = useOfficeReminders('poaEnd');
 const [items, setItems] = useState<PowerOfAttorney[]>([]);
 const [client, setClient] = useState<OfficeOption | null>(null);
 const [loading, setLoading] = useState(false);
 const [saving, setSaving] = useState(false);
 const [isAdding, setIsAdding] = useState(false);
 const [searchQuery, setSearchQuery] = useState('');
 const [query] = useSearchParams();
 const [showDetails, setShowDetails] = useState(!!query.get('power'));
 const [loadFailed, setLoadFailed] = useState(false);
 const [cancelTarget, setCancelTarget] = useState<PowerOfAttorney | null>(null);

 const { control, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm<FormData>({
  resolver: zodResolver(schema),
  defaultValues: {
   clientId: '',
   poaType: 'general',
   number: '',
   title: '',
   issuingAuthority: '',
   issueDate: new Date().toISOString().slice(0, 10),
  },
 });

 const watchedPoaType = watch('poaType');

 const filteredItems = useMemo(() => {
  const q = normalizeCaseSearchText(searchQuery);
  if (!q) return items;
  return items.filter(item =>
   [item.title, item.number, item.clientName, item.issuingAuthority, item.serialNumber]
    .some(value => normalizeCaseSearchText(value).includes(q)));
 }, [items, searchQuery]);

 const [selection,setSelection]=useState<string | null>(() => query.get('power'));
 const [statusTab,setStatusTab]=useState(0);
 const visibleItems=filteredItems.filter(item=>statusTab===0 || item.isCanceled===(statusTab===2));
 const selected=visibleItems.find(item=>item.id===selection) ?? visibleItems[0];
 const loadItems = async () => {
  setLoading(true);
  setLoadFailed(false);
  try {
   const response = await api.get<PowerOfAttorney[] | ApiResult<PowerOfAttorney[]>>('/PowerOfAttorney/mine');
   setItems(unwrapList(response.data));
  } catch {
   setLoadFailed(true);
  } finally {
   setLoading(false);
  }
 };

 useEffect(() => {
  void loadItems();

 }, []);

 const onSubmit = async (data: FormData) => {
  if (saving) return;
  setSaving(true);
  try {
   const requestBody = {
    number: data.number,
    title: data.title,
    issuingAuthority: data.issuingAuthority,
    issueDate: `${data.issueDate}T00:00:00`,
    poaType: data.poaType,
   };
   const response = data.clientId
    ? await api.post<PowerOfAttorney | ApiResult<PowerOfAttorney>>('/PowerOfAttorney', { ...requestBody, clientId: data.clientId })
    : await api.post<PowerOfAttorney | ApiResult<PowerOfAttorney>>('/PowerOfAttorney/mine', requestBody);
   const saved = unwrapData<PowerOfAttorney>(response.data);

   setItems((current) => [{ ...saved, clientName: saved.clientName ?? (client?.id === data.clientId ? client?.label : null) }, ...current]);
   setSelection(saved.id);
   setStatusTab(0);
   setSearchQuery('');
   setClient(null);
   reset({
    clientId: '',
    poaType: 'general',
    number: '',
    title: '',
    issuingAuthority: '',
    issueDate: new Date().toISOString().slice(0, 10),
   });
   setIsAdding(false);
   sileo.success({ title: 'تم حفظ التوكيل' });
  } catch {
   sileo.error({ title: 'تعذّر حفظ التوكيل. راجع البيانات وحاول مرة أخرى.' });
  } finally {
   setSaving(false);
  }
 };

 const cancelPowerOfAttorney = async (target: PowerOfAttorney, reason: string) => {
  const response = await api.put<PowerOfAttorney | ApiResult<PowerOfAttorney>>(`/PowerOfAttorney/${target.id}/cancel`, { reason });
  const canceled = unwrapData<PowerOfAttorney>(response.data);
  if (reminders.saved.has(canceled.id)) reminders.local.save(canceled.id);
  setItems(current => current.map(item => item.id === canceled.id
    ? { ...item, ...canceled, clientName: canceled.clientName ?? item.clientName }
    : item));
  sileo.success({ title: 'تم إلغاء التوكيل' });
 };

 return (
  <section className="power-attorneys-page office-library-records office-reference-frame office-reference-tabs">
  <Container>
  <OfficeHeader title="التوكيلات" trail="أدوات المكتب" action={
    <OfficeButton className="office-library-create" icon={isAdding ? undefined : ArrowLeft} secondary={isAdding} disabled={saving} onClick={() => setIsAdding(value => !value)}>{isAdding ? 'إغلاق' : 'إضافة توكيل'}</OfficeButton>
  }/>

  {isAdding && (
  <form className="office-panel pa-form office-reference-fields" dir="rtl" onSubmit={handleSubmit(onSubmit)}>
  <div className="pa-form-grid">
  <Controller name="poaType" control={control} render={({ field }) => (
   <Select
   label="نوع التوكيل"
   labelPlacement="outside"
   variant="bordered"
   radius="md"
   selectedKeys={new Set([field.value])}
   onSelectionChange={(keys) => {
    if (keys === 'all') return;
    const selected = Array.from(keys)[0];
    field.onChange(selected ? String(selected) : 'general');
    if (selected !== 'specific') { setClient(null); setValue('clientId', ''); }
   }}
   >
   {POA_TYPES.map((t) => (
    <SelectItem key={t.key} textValue={t.label}>{t.label}</SelectItem>
   ))}
   </Select>
  )} />
  {watchedPoaType === 'specific' && (
   <Controller name="clientId" control={control} render={({ field }) => (
   <OfficeRecordPicker resource="Client" label="الموكل" error={errors.clientId?.message} value={client} onChange={option => { setClient(option); field.onChange(option?.id ?? ''); }} />
   )} />
  )}
  <Controller name="number" control={control} render={({ field }) => (
  <CustomInput label="رقم التوكيل" placeholder="مثال: 1234 لسنة 2026" {...field} isInvalid={!!errors.number} errorMessage={errors.number?.message} />
  )} />
  <Controller name="title" control={control} render={({ field }) => (
  <CustomInput label="عنوان التوكيل" placeholder="توكيل رسمي عام قضايا" {...field} isInvalid={!!errors.title} errorMessage={errors.title?.message} />
  )} />
  <Controller name="issuingAuthority" control={control} render={({ field }) => (
  <CustomInput label="جهة الإصدار" placeholder="مكتب توثيق..." {...field} isInvalid={!!errors.issuingAuthority} errorMessage={errors.issuingAuthority?.message} />
  )} />
  <Controller name="issueDate" control={control} render={({ field }) => (
  <CustomInput label="تاريخ الإصدار" type="date" {...field} isInvalid={!!errors.issueDate} errorMessage={errors.issueDate?.message} />
  )} />
  </div>
  <div className="pa-form-actions">
  <OfficeButton secondary disabled={saving} onClick={() => setIsAdding(false)}>إلغاء</OfficeButton>
  <OfficeButton type="submit" icon={Save} disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ التوكيل'}</OfficeButton>
  </div>
  </form>
  )}

  <div className="office-split"><div className="office-panel">
  <OfficeSearch label="ابحث باسم الموكل أو رقم التوكيل" compactPlaceholder="اسم الموكل أو رقم التوكيل" value={searchQuery} onChange={setSearchQuery}/><OfficeTabs labels={['الكل','غير ملغاة','ملغاة']} active={statusTab} onChange={setStatusTab}/>
  <section className="pa-table-section">
  <h2>التوكيلات المسجلة</h2>
  {loading ? <OfficePlaceholder variant="table" label="جارٍ تحميل التوكيلات…" /> : loadFailed ? (
    <button type="button" className="office-link" onClick={() => void loadItems()}>
      تعذّر تحميل التوكيلات · إعادة المحاولة
    </button>
  ) : items.length === 0 ? (
    <div className="pa-empty">
      <MdOutlineAssignmentInd aria-hidden/>
      <p>لا توجد توكيلات مسجلة بعد</p>
      {!isAdding && <button type="button" onClick={() => setIsAdding(true)}>إضافة أول توكيل</button>}
    </div>
  ) : visibleItems.length === 0 ? <p>لا توجد توكيلات تطابق البحث أو الفلتر.</p> : (
    <div className="office-table-scroll office-records">
      <table role="table" className="office-table office-record-table pa-table" aria-label="التوكيلات المسجلة">
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col">التوكيل</th><th role="columnheader" scope="col">الموكل</th>
          <th role="columnheader" scope="col">جهة الإصدار</th><th role="columnheader" scope="col">الحالة</th>
        </tr></thead>
        <tbody role="rowgroup">{visibleItems.map(item => <tr role="row" key={item.id}>
          <td role="cell" className="office-record-name">
            <button type="button" className="office-link pa-open-record" aria-haspopup="dialog"
              onClick={() => { setSelection(item.id); setShowDetails(true); }}>
              {`${item.title} · ${item.number}`}
              <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/>
            </button>
          </td>
          <td role="cell">
            <span className="office-record-label" aria-hidden>الموكل</span>
            <span>{item.clientName || '—'}</span>
          </td>
          <td role="cell">
            <span className="office-record-label" aria-hidden>جهة الإصدار</span>
            <span>{item.issuingAuthority}</span>
          </td>
          <td role="cell">
            <span className="office-record-label" aria-hidden>الحالة</span>
            <span className={item.isCanceled || (reminders.saved.get(item.id) ?? "9999") <= format(new Date(),"yyyy-MM-dd") ? 'pa-badge pa-badge-canceled' : 'pa-badge pa-badge-active'}>
              {item.isCanceled ? 'ملغى' : followUpLabel('poaEnd', reminders.saved.get(item.id)) || 'سارٍ'}
            </span>
          </td>
        </tr>)}</tbody>
      </table>
    </div>
  )}
  </section>
  </div>

  {selected && <OfficeContext title="التوكيل المختار" icon={Stamp} rows={[['الرقم',selected.number],['صاحب التوكيل',selected.clientName],['الجهة',selected.issuingAuthority]]}/>}</div>
  {showDetails && selected && selected.id === selection && <FormModal isOpen appearance="office" title={selected.title} onClose={() => setShowDetails(false)}>
    <div dir="rtl" className="office-save-facts">
      <dl className="office-data-pair">
        <div><dt>رقم التوكيل</dt><dd>{selected.number}</dd></div>
        <div><dt>الرقم المسلسل</dt><dd>{selected.serialNumber}</dd></div>
        <div><dt>تاريخ الإصدار</dt><dd>{format(parseISO(selected.issueDate), 'yyyy/MM/dd')}</dd></div>
        <div><dt>النوع</dt><dd>{selected.poaType === 'general' ? 'عام' : 'خاص'}</dd></div>
      </dl>
      {!selected.isCanceled && <FollowUpDate key={selected.id} reminders={reminders} id={selected.id} kind="poaEnd"/>}
      {selected.isCanceled ? <p>ملغى{selected.cancellationReason && ' · ' +
        poaCancellationReasonLabel(selected.cancellationReason)}</p>
        : <OfficeButton secondary onClick={() => {
          setShowDetails(false); setCancelTarget(selected);
        }}>إلغاء التوكيل</OfficeButton>}
    </div>
  </FormModal>}
  {cancelTarget && <CancelPowerOfAttorneyDialog key={cancelTarget.id} target={cancelTarget}
    onClose={() => setCancelTarget(null)} onConfirm={reason => cancelPowerOfAttorney(cancelTarget, reason)} />}
  </Container>
  </section>
 );
};

export default PowerOfAttorneysPage;
