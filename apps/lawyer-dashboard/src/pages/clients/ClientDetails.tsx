import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { OfficeButton, OfficeHeader, OfficeTabs } from '../../components/office/OfficeUI';
import usePageTitle from '../../hooks/usePageTitle';
import { useDirectoryRowFocus } from '../../hooks/useDirectoryRowFocus';
import './ClientDetails.css';
import { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { format, isValid, parseISO } from 'date-fns';
import { ar } from 'date-fns/locale/ar';


import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import thunkGetClientDetails from '../../redux/clients/thunk/thunkGetClientDetails';
import thunkUpdateClient from '../../redux/clients/thunk/thunkUpdateClient';
import thunkGetClientPOAs from '../../redux/clients/thunk/thunkGetClientPOAs';
import thunkCancelPOA from '../../redux/clients/thunk/thunkCancelPOA';
import { useParams, useLocation, useSearchParams, Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { sileo } from "sileo";
import { FiEye, FiTrash2 } from 'react-icons/fi';
import { MdOutlineFilePresent } from 'react-icons/md';
import { HiOutlineDocumentText } from 'react-icons/hi';
import DocumentHandoffTab from './tabs/DocumentHandoffTab';
import ClientOverview from '../office/ClientOverview';
import Register from '../office/Register';
import { Tooltip } from '@heroui/react';
import '../../components/office/OfficeRecordTable.css';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import FormModal from '../../components/ui/form/FormModal';
import CancelPowerOfAttorneyDialog from '../../components/office/CancelPowerOfAttorneyDialog';
import { poaCancellationReasonLabel } from '../../components/office/poaCancellationReasons';
import { ClientPhone } from './ClientPhone';
import type { TClientPOA } from '../../redux/clients/clientsSlice';
import type { CaseClientOrigin } from '../cases/caseFileNavigation';



const schema = z.object({
 clientName: z.string().trim().min(1, 'الاسم مطلوب'),
 phoneNumber: z.string().trim().min(1, 'رقم الهاتف مطلوب'),
 email: z.string().email('البريد الإلكتروني غير صالح').or(z.string().length(0)).nullable(),
 notes: z.string().nullable(),
 nationalId: z.string().nullable().optional(),
 address: z.string().nullable().optional(),
 governorate: z.string().nullable().optional(),
});

type FormData = z.infer<typeof schema>;
const fileOrigin = import.meta.env.VITE_API_BASE_URL?.replace(/\/api\/v1\/?$/, '') ?? '';

function formatClientDate(value?: string | null, pattern = 'yyyy/MM/dd') {
 if (!value) return null;
 const date = parseISO(value);
 return isValid(date) ? format(date, pattern, { locale: ar }) : null;
}

const editFields: ReadonlyArray<{
 name: Exclude<keyof FormData, 'notes'>;
 label: string;
 type?: 'tel' | 'email';
 dir?: 'ltr';
 inputMode?: 'numeric';
 required?: boolean;
}> = [
 { name: 'clientName', label: 'الاسم الكامل', required: true },
 { name: 'phoneNumber', label: 'رقم الهاتف', type: 'tel', dir: 'ltr', required: true },
 { name: 'nationalId', label: 'الرقم القومي', inputMode: 'numeric', dir: 'ltr' },
 { name: 'email', label: 'البريد الإلكتروني', type: 'email', dir: 'ltr' },
 { name: 'governorate', label: 'المحافظة' },
 { name: 'address', label: 'العنوان التفصيلي' },
];

const detailTabs = [
 { key: 'cases', label: 'القضايا' },
 { key: 'accounts', label: 'الحسابات' },
 { key: 'documents', label: 'المستندات' },
 { key: 'powers-of-attorney', label: 'التوكيلات' },
 { key: 'contacts', label: 'التواصل والطلبات' },
] as const;
const detailTabLabels = detailTabs.map(option => option.label);
const clientFileClassName = 'client-details office-page office-reference-frame office-reference-tabs';

const ClientDetails = ({ id }: { id?: string }) => {
  usePageTitle('بيانات الموكل');
 const { state, search, key: locationKey } = useLocation();
 const [params, setParams] = useSearchParams();
 const previousSearch = state?.clientDirectorySearch;
 const returnSearch = typeof previousSearch === 'string' && previousSearch.startsWith('?') ? previousSearch : '';
 const directoryState = typeof previousSearch === 'string' && id ? {
   returnClientId: id,
   returnClientAction: state?.clientDirectoryAction === 'name' ? 'name' : undefined,
 } : undefined;
 const clientTrail = <>
   <Link to={{ pathname: '/clients', search: returnSearch }} state={directoryState}>الموكلون</Link>
   <span className="office-reference-divider" aria-hidden>{'　 /　'}</span>ملف الموكل
 </>;
 const dispatch = useAppDispatch();
 const { clientDetails, detailStatus, updateLoading, clientPOAs, poaLoading } = useAppSelector((state) => state.clients);
 const { user } = useAppSelector((state) => state.auth);
 const tab = Math.max(0, detailTabs.findIndex(option => option.key === params.get('tab')));
 const casePanelRef = useRef<HTMLElement>(null);
 const [initialLoadFinished, setInitialLoadFinished] = useState(false);
 const returnCaseId = typeof state?.returnCaseId === 'string' ? state.returnCaseId : undefined;
 useDirectoryRowFocus(casePanelRef, locationKey,
   returnCaseId && initialLoadFinished && detailStatus === 'succeeded' && clientDetails?.id === id && tab === 0
     ? `a[data-case-open="${CSS.escape(returnCaseId)}"]` : undefined);
 const changeTab = (index: number) => {
   const next = new URLSearchParams(params);
   if (index === 0) next.delete('tab');
   else next.set('tab', detailTabs[index].key);
   setParams(next, { replace: true, state });
 };
 const [handoffRevision, updateHandoffs] = useState(0);
 const [isEditing, setIsEditing] = useState(false);
 const [editFailed, setEditFailed] = useState(false);
  const [cancelPoaTarget, setCancelPoaTarget] = useState<TClientPOA | null>(null);
 const [deleteFileTarget, setDeleteFileTarget] = useState<{ id: string | number; fileName: string } | null>(null);
 const fileInput = useRef<HTMLInputElement>(null);

 const { register, handleSubmit, reset, formState: { errors } } = useForm<FormData>({
 resolver: zodResolver(schema),
 defaultValues: { clientName: '', phoneNumber: '', email: '', notes: '', nationalId: '', address: '', governorate: '' }
 });

 useEffect(() => {
   if (!user || !id) return;
   let current = true;
   const request = dispatch(thunkGetClientDetails({ clientID: id }));
   dispatch(thunkGetClientPOAs({ clientId: id }));
   void request.then(() => {
     if (current) setInitialLoadFinished(true);
   });
   return () => { current = false; };
 }, [dispatch, user, id]);

 useEffect(() => {
 if (clientDetails) {
 reset({
 clientName: clientDetails.clientName || '',
 phoneNumber: clientDetails.phoneNumber || '',
 email: clientDetails.email || '',
 notes: clientDetails.notes || '',
 nationalId: clientDetails.nationalId || '',
 address: clientDetails.address || '',
 governorate: clientDetails.governorate || ''
 });
 }
 }, [clientDetails, reset]);

 const savingDetails = updateLoading === 'pending';

 const closeEditor = () => {
   if (savingDetails) return;
   reset();
   setEditFailed(false);
   setIsEditing(false);
 };

 const saveDetails = async (data: FormData) => {
   if (!id || !clientDetails || savingDetails) return;
   setEditFailed(false);
   try {
     await dispatch(thunkUpdateClient({ clientId: id, ...data, caseId: clientDetails.caseId })).unwrap();
     sileo.success({ title: 'تم تحديث بيانات الموكل بنجاح' });
     setIsEditing(false);
   } catch {
     setEditFailed(true);
   }
 };

 const cancelPowerOfAttorney = async (target: TClientPOA, reason: string) => {
   await dispatch(thunkCancelPOA({ poaId: target.id, reason })).unwrap();
   sileo.success({ title: 'تم إلغاء التوكيل' });
 };

 const confirmDeleteFile = async () => {
 if (!deleteFileTarget || !clientDetails) return;
 try {
 const api = (await import('../../APIs/api')).default;
 await api.delete(`/Client/${clientDetails.id}/files/${deleteFileTarget.id}`);
 } catch {
 throw new Error('تعذّر حذف الملف. أعد المحاولة.');
 }
 setDeleteFileTarget(null);
 sileo.success({ title: 'تم حذف الملف بنجاح.' });
 void dispatch(thunkGetClientDetails({ clientID: clientDetails.id }));
 };

 if (detailStatus === 'failed' && id) {
   return (
     <section className={clientFileClassName}>
       <OfficeHeader title="بيانات الموكل" trail={clientTrail}/>
       <div className="office-panel office-choice-notice">
         <p role="alert">تعذّر تحميل ملف الموكل.</p>
         <OfficeButton secondary onClick={() => dispatch(thunkGetClientDetails({ clientID: id }))}>إعادة المحاولة</OfficeButton>
       </div>
     </section>
   );
 }
 if (detailStatus === 'pending' || !clientDetails || clientDetails.id !== id) {
   return (
     <section className={clientFileClassName}>
       <OfficeHeader title="بيانات الموكل" trail={clientTrail} action={<OfficeButton secondary disabled>تعديل البيانات</OfficeButton>}/>
       <p className="sr-only" role="status">جارٍ تحميل ملف الموكل…</p>
       <dl className="office-data-pair" aria-hidden="true">
         <div><dt>الهاتف</dt><dd><span className="office-loading-line"/></dd></div>
         <div><dt>المحافظة</dt><dd><span className="office-loading-line"/></dd></div>
       </dl>
       <OfficeTabs labels={detailTabLabels} active={tab} onChange={changeTab}/>
       <div className="office-panel client-cases-panel" aria-hidden="true">
         <h2>{tab === 0 ? 'القضايا المرتبطة' : detailTabs[tab].label}</h2>
         <div className="client-case-row"><span className="office-loading-line"/></div>
       </div>
     </section>
   );
 }

 const activeCasesCount = clientDetails.cases?.filter(c => c.status === 0 || c.status === 'Open' || c.status === 'Active').length || 0;
 const closedCasesCount = clientDetails.cases?.filter(c => c.status === 1 || c.status === 'Closed').length || 0;
 const joinedDate = formatClientDate(clientDetails.creationDate, 'd MMMM yyyy');
 const caseClientOrigin: CaseClientOrigin = {
   kind: 'file', clientId: clientDetails.id, fileSearch: search,
   directorySearch: directoryState ? returnSearch : undefined,
 };

 return (
 <section className={clientFileClassName}>
 <OfficeHeader title={clientDetails.clientName} trail={clientTrail}
   action={<OfficeButton secondary onClick={() => setIsEditing(true)}>تعديل البيانات</OfficeButton>}/>
 <dl className="office-data-pair">
   <div><dt>الهاتف</dt><dd><ClientPhone phone={clientDetails.phoneNumber}/></dd></div>
   <div><dt>المحافظة</dt><dd>{clientDetails.governorate || '—'}</dd></div>
   <div><dt>القضايا النشطة</dt><dd>{activeCasesCount.toLocaleString('ar-EG')}</dd></div>
   <div><dt>القضايا المغلقة</dt><dd>{closedCasesCount.toLocaleString('ar-EG')}</dd></div>
 </dl>
 {tab===0 && <ClientOverview key={clientDetails.id} id={clientDetails.id} phone={clientDetails.phoneNumber} name={clientDetails.clientName}/>}
 <OfficeTabs labels={detailTabLabels} active={tab} onChange={changeTab}/>
 <div className="office-client-tabs">

 <div className="lg:col-span-4 flex flex-col gap-6">

 <section ref={casePanelRef} hidden={tab!==0} tabIndex={-1} aria-label="القضايا المرتبطة"
   className="office-panel client-cases-panel office-directory">
   <h2>القضايا المرتبطة</h2>
   {clientDetails.cases?.length ? (
     <div className="client-case-rows">
       {clientDetails.cases.map(courtCase => (
         <div key={courtCase.id} className="client-case-row">
           <div>
             <b>{[courtCase.title, courtCase.number].filter(Boolean).join(' · ')}</b>
             <small>{[courtCase.caseTypeName, courtCase.court].filter(Boolean).join(' · ')}</small>
           </div>
           <Link to={`/cases/${courtCase.id}`} state={{ caseClientOrigin }} data-case-open={courtCase.id} className="office-secondary">فتح القضية</Link>
         </div>
       ))}
     </div>
   ) : (
     <div className="client-case-row">
       <p>لا توجد قضايا مرتبطة بهذا الموكل.</p>
       <Link to="/cases" className="office-secondary">فتح قائمة القضايا</Link>
     </div>
   )}
 </section>
 </div>

 <div className="lg:col-span-8 flex flex-col gap-6">

 <section hidden={tab!==3} className="office-panel client-poa-panel">
   <h2>توكيلات الموكل{poaLoading === 'succeeded' && ` (${clientPOAs.length.toLocaleString('ar-EG')})`}</h2>
   {!clientPOAs.length && poaLoading === 'pending' ? <OfficePlaceholder label="جارٍ تحميل التوكيلات…" /> :
   !clientPOAs.length && poaLoading === 'failed' ? (
     <div className="office-choice-notice">
       <p role="alert">تعذّر تحميل التوكيلات.</p>
       <OfficeButton secondary onClick={() => dispatch(thunkGetClientPOAs({ clientId: clientDetails.id }))}>إعادة المحاولة</OfficeButton>
     </div>
   ) : !clientPOAs.length ? <p>لا توجد توكيلات مسجّلة لهذا الموكل.</p> : (
     <div className="office-table-scroll office-records client-records">
       <table role="table" className="office-table office-record-table" aria-label="توكيلات الموكل">
         <thead role="rowgroup"><tr role="row">
           <th role="columnheader" scope="col">التوكيل</th>
           <th role="columnheader" scope="col">جهة الإصدار</th>
           <th role="columnheader" scope="col">الحالة</th>
           <th role="columnheader" scope="col">التاريخ</th>
           <th role="columnheader" scope="col"><span className="sr-only">الإجراءات</span></th>
         </tr></thead>
         <tbody role="rowgroup">{clientPOAs.map(poa => {
           const date = formatClientDate(poa.isCanceled ? poa.cancellationDate : poa.issueDate);
           return <tr role="row" key={poa.id}>
             <td role="cell" className="office-record-name">
               <strong>{poa.title}</strong>
               <small className="client-record-meta">{poa.number} · مسلسل <bdi>{poa.serialNumber}</bdi></small>
             </td>
             <td role="cell"><span className="office-record-label" aria-hidden>جهة الإصدار</span>{poa.issuingAuthority}</td>
             <td role="cell">
               <span className="office-record-label" aria-hidden>الحالة</span>
               <span className="office-status" data-status={poa.isCanceled ? 'inactive' : undefined}>{poa.isCanceled ? 'ملغى' : 'سارٍ'}</span>
               {poa.isCanceled && poa.cancellationReason && <small className="client-record-meta">{poaCancellationReasonLabel(poa.cancellationReason)}</small>}
             </td>
             <td role="cell">
               <span className="office-record-label" aria-hidden>التاريخ</span>
               {date ? <>{poa.isCanceled ? 'أُلغي' : 'أُصدر'} <bdi>{date}</bdi></> : 'غير متاح'}
             </td>
             <td role="cell" className={poa.isCanceled ? 'client-record-no-action' : 'office-record-actions'}>
               {!poa.isCanceled && <OfficeButton secondary aria-haspopup="dialog" disabled={poaLoading === 'pending'}
                 onClick={() => setCancelPoaTarget(poa)}>إلغاء التوكيل</OfficeButton>}
             </td>
           </tr>;
         })}</tbody>
       </table>
     </div>
   )}
 </section>

 <section hidden={tab!==2} className="office-panel client-files-panel">
 <div className="office-panel-head">
 <h2>المستندات والملفات ({clientDetails.files?.length || 0})</h2>
 <input
 type="file"
 ref={fileInput}
 hidden
 onChange={async (e) => {
 if (e.target.files && e.target.files[0]) {
 const file = e.target.files[0];
 const formData = new FormData();
 formData.append('file', file);
 const toastId = sileo.show({ type: "loading", title: 'جاري رفع الملف...' });
 try {
 const api = (await import('../../APIs/api')).default;
 await api.post(`/Client/${clientDetails.id}/files`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
 sileo.success({ title: 'تم رفع الملف بنجاح.' });
 dispatch(thunkGetClientDetails({ clientID: clientDetails.id }));
 } catch {
 sileo.error({ title: 'تعذّر رفع الملف. تحقق من حجمه وصيغته.' });
 } finally {
 sileo.dismiss(toastId);
 }
 e.target.value = '';
 }
 }}
 />
 <OfficeButton icon={Upload} onClick={() => fileInput.current?.click()}>رفع ملف</OfficeButton>
 </div>
 <div>
 {!Array.isArray(clientDetails.files) || clientDetails.files.length === 0 ? (
 <div className="cd-empty">
  <MdOutlineFilePresent className="cd-empty-icon" />
  <p>لا توجد ملفات مرتبطة بهذا الموكل</p>
  </div>
 ) : (
 <div className="office-table-scroll office-records">
   <table role="table" className="office-table office-record-table client-file-table" aria-label="جدول ملفات الموكل">
     <thead role="rowgroup">
       <tr role="row">
         <th role="columnheader" scope="col">اسم الملف</th>
         <th role="columnheader" scope="col">الحجم</th>
         <th role="columnheader" scope="col">التاريخ</th>
         <th role="columnheader" scope="col"><span className="sr-only">الإجراءات</span></th>
       </tr>
     </thead>
     <tbody role="rowgroup">{clientDetails.files.map(file => {
       const path = file.filePath?.trim();
       const fileUrl = path && (path.startsWith('http') ? path : fileOrigin + path);
       return (
         <tr key={file.id} role="row">
           <td role="cell" className="office-record-name">
             <div className="client-file-name">
               <HiOutlineDocumentText size={18} aria-hidden />
               {fileUrl ? (
                 <a href={fileUrl} target="_blank" rel="noreferrer" className="office-link">{file.fileName}</a>
               ) : <span>{file.fileName}</span>}
             </div>
             {!fileUrl && <small className="client-file-unavailable">الملف غير متاح</small>}
           </td>
           <td role="cell"><span className="office-record-label" aria-hidden>الحجم</span><bdi>{(file.fileSize / 1024).toFixed(1)} KB</bdi></td>
           <td role="cell"><span className="office-record-label" aria-hidden>التاريخ</span><bdi>{formatClientDate(file.creationDate) ?? '—'}</bdi></td>
           <td role="cell" className="office-record-actions">
             <div className="client-file-actions">
               {fileUrl && <Tooltip content="عرض الملف">
                 <a href={fileUrl} target="_blank" rel="noreferrer" className="cd-icon-btn"
                   aria-label={`عرض الملف ${file.fileName}`}><FiEye size={16} aria-hidden /></a>
               </Tooltip>}
               <Tooltip content="حذف الملف" color="danger">
                 <button type="button" className="cd-icon-btn cd-icon-btn-danger" aria-label={`حذف الملف ${file.fileName}`}
                   onClick={() => setDeleteFileTarget({ id: file.id, fileName: file.fileName })}>
                   <FiTrash2 size={16} aria-hidden />
                 </button>
               </Tooltip>
             </div>
           </td>
         </tr>
       );
     })}</tbody>
   </table>
 </div>
 )}
 </div>
 </section>

 <div className="client-support-panels">
 {(tab===1 || tab===2 || tab===4) && <Register key={clientDetails.id + '-' + tab}
   section={tab===1 ? 'money' : tab===2 ? 'originals' : 'contacts'}
   client={{ clientId:clientDetails.id, clientName:clientDetails.clientName }} changed={() => updateHandoffs(n => n+1)}/>}
 {(tab===0 || tab===2) && <DocumentHandoffTab key={clientDetails.id + '-' + handoffRevision} clientId={clientDetails.id}/>}
 </div>
 </div>
 </div>

 {isEditing && (
 <FormModal isOpen onClose={closeEditor} title="تعديل بيانات الموكل" appearance="office" size="2xl" isDismissable={!savingDetails}>
   <form className="office-save-facts office-reference-fields client-edit-form" dir="rtl" noValidate
     onSubmit={handleSubmit(saveDetails)}>
     <div className="client-edit-grid">
       {editFields.map(({ name, label, ...inputProps }) => {
         const error = errors[name]?.message;
         const inputId = `client-edit-${name}`;
         return (
           <div className="office-field" key={name}>
             <label htmlFor={inputId}>{label}</label>
             <input id={inputId} {...register(name)} {...inputProps} disabled={savingDetails}
               aria-invalid={Boolean(error)} aria-describedby={error ? `${inputId}-error` : undefined}/>
             {error && <span id={`${inputId}-error`} className="client-edit-error" role="alert">{error}</span>}
           </div>
         );
       })}
     </div>
     <label className="office-field">
       ملاحظات
       <textarea rows={3} disabled={savingDetails} {...register('notes')}/>
     </label>
     <details className="client-edit-summary">
       <summary>ملخص ملف الموكل</summary>
       <dl>
         {joinedDate && <div><dt>تاريخ التسجيل</dt><dd>{joinedDate}</dd></div>}
         <div><dt>القضايا النشطة</dt><dd>{activeCasesCount.toLocaleString('ar-EG')}</dd></div>
         <div><dt>القضايا المغلقة</dt><dd>{closedCasesCount.toLocaleString('ar-EG')}</dd></div>
         <div><dt>التوكيلات</dt><dd>{poaLoading === 'succeeded' ? (clientPOAs?.length ?? 0).toLocaleString('ar-EG') : '—'}</dd></div>
       </dl>
       {(clientDetails.phoneNumber || clientDetails.email) && (
         <div className="client-contact-actions">
           {clientDetails.phoneNumber && <a href={`tel:${clientDetails.phoneNumber}`}>اتصل بالموكل</a>}
           {clientDetails.email && <a href={`mailto:${clientDetails.email}`}>راسل الموكل</a>}
         </div>
       )}
     </details>
     {editFailed && <p className="client-edit-error" role="alert">تعذّر حفظ التغييرات. أعد المحاولة.</p>}
     <div className="office-save-actions">
       <OfficeButton type="submit" disabled={savingDetails}>{savingDetails ? 'جارٍ حفظ التعديلات…' : 'حفظ التعديلات'}</OfficeButton>
       <OfficeButton secondary disabled={savingDetails} onClick={closeEditor}>إلغاء</OfficeButton>
     </div>
   </form>
 </FormModal>
 )}

 {cancelPoaTarget && <CancelPowerOfAttorneyDialog key={cancelPoaTarget.id} target={cancelPoaTarget}
   onClose={() => setCancelPoaTarget(null)} onConfirm={reason => cancelPowerOfAttorney(cancelPoaTarget, reason)} />}
 <ConfirmDialog
  isOpen={deleteFileTarget !== null}
  onClose={() => setDeleteFileTarget(null)}
  onConfirm={confirmDeleteFile}
  title="حذف الملف"
  description={deleteFileTarget ? `هل أنت متأكد من حذف الملف "${deleteFileTarget.fileName}"؟` : ''}
  confirmText="حذف"
  cancelText="إلغاء"
  danger
 />

 </section>
 );
};

export default function ClientDetailsRoute() {
 const { id } = useParams();
 return <ClientDetails key={id} id={id}/>;
}
