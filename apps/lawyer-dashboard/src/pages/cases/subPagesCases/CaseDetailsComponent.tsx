import { SelectItem } from '@heroui/react';
import { OfficeMultiSelect } from '../../../components/office/OfficeMultiSelect';
import { OfficeButton } from '../../../components/office/OfficeUI';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type Ref } from'react';
import { Pencil, Save, X } from'lucide-react';
import { sileo } from'sileo';
import { useAppDispatch, useAppSelector } from'../../../hooks/reduxHooks';
import { setSingleCase, type TCase } from'../../../redux/cases/casesSlice';
import thunkUpdateCase from'../../../redux/cases/thunk/thunkUpdateCase';
import thunkGetAllCaseType from'../../../redux/caseType/thunk/thunkGetAllCaseType';
import {
 fetchInternalRegulations,
 updateCaseInternalRegulations,
} from'../../../redux/internalRegulations/internalRegulationsSlice';

type TCaseDetailsComponent = {
 singleCase: TCase;
 factsHeadingRef: Ref<HTMLHeadingElement>;
 onAddFact: () => void;
 caseUpdateBlocked: boolean;
}

const creationDateFormatter = new Intl.DateTimeFormat('en-CA', {
 year:'numeric',
 month:'2-digit',
 day:'2-digit',
});

const toDateInputValue = (date: string) => {
 const parsedDate = new Date(date);
 if (Number.isNaN(parsedDate.getTime())) return'';
 return creationDateFormatter.format(parsedDate);
};

const CaseDetailsComponent = ({ singleCase, factsHeadingRef, onAddFact, caseUpdateBlocked }: TCaseDetailsComponent) => {
 const dispatch = useAppDispatch();
 const { caseType } = useAppSelector((state) => state.caseType);
 const {
 regulations: internalRegulations,
 totalRecords: internalRegulationsTotal,
 loading: internalRegulationsLoading,
 } = useAppSelector((state) => state.internalRegulations);
 const linkedRegulations = useMemo(
 () => singleCase.internalRegulations ?? [],
 [singleCase.internalRegulations]
 );
 const [selectedRegulationIds, setSelectedRegulationIds] = useState<string[]>([]);
 const [savingReferences, setSavingReferences] = useState(false);
 const [isEditingDetails, setIsEditingDetails] = useState(false);
 const [savingDetails, setSavingDetails] = useState(false);
 const [detailsSaveError, setDetailsSaveError] = useState('');
 const [detailsForm, setDetailsForm] = useState({
 number: singleCase.number ??'',
 court: singleCase.court ??'',
 caseTypeIds: singleCase.caseTypeIds?.length ? singleCase.caseTypeIds.map(String) : [String(singleCase.caseTypeId)],
 clientName: singleCase.clientName ??'',
 apponentName: singleCase.apponentName ??'',
 creationDate: toDateInputValue(singleCase.creationDate),
 });

 const resetDetailsForm = useCallback(() => {
 setDetailsForm({
 number: singleCase.number ??'',
 court: singleCase.court ??'',
 caseTypeIds: singleCase.caseTypeIds?.length ? singleCase.caseTypeIds.map(String) : [String(singleCase.caseTypeId)],
 clientName: singleCase.clientName ??'',
 apponentName: singleCase.apponentName ??'',
 creationDate: toDateInputValue(singleCase.creationDate),
 });
 }, [singleCase]);

 useEffect(() => {
 if (internalRegulations.length === 0) {
 dispatch(fetchInternalRegulations({ page: 1, pageSize: 200 }));
 }
 }, [dispatch, internalRegulations.length]);

 useEffect(() => {
 if (caseType.length === 0) {
 dispatch(thunkGetAllCaseType());
 }
 }, [caseType.length, dispatch]);

 useEffect(() => {
 if (!isEditingDetails) resetDetailsForm();
 }, [isEditingDetails, resetDetailsForm]);

 useEffect(() => {
 setSelectedRegulationIds(
 linkedRegulations
 .filter((regulation) => regulation.isActive)
 .map((regulation) => regulation.id)
 );
 }, [linkedRegulations]);

 const activeRegulations = useMemo(
 () => internalRegulations.filter((regulation) => regulation.isActive),
 [internalRegulations]
 );

 const saveDetails = async (event: FormEvent<HTMLFormElement>) => {
 event.preventDefault();
 if (!isEditingDetails || savingDetails || caseUpdateBlocked) return;

 const caseTypeIds = detailsForm.caseTypeIds.map(Number).filter((id) => Number.isFinite(id) && id > 0);
 if (!detailsForm.court.trim() || !detailsForm.clientName.trim() || !detailsForm.apponentName.trim() || caseTypeIds.length === 0) {
 setDetailsSaveError('أكمل بيانات القضية الأساسية قبل الحفظ.');
 return;
 }

 setSavingDetails(true);
 setDetailsSaveError('');
 try {
 await dispatch(thunkUpdateCase({
 id: String(singleCase.id),
 number: detailsForm.number.trim(),
 caseTypeIds,
 court: detailsForm.court.trim(),
 clientName: detailsForm.clientName.trim(),
 apponentName: detailsForm.apponentName.trim(),
 creationDate: detailsForm.creationDate ? new Date(`${detailsForm.creationDate}T00:00:00`).toISOString() : undefined,
 })).unwrap();
 setIsEditingDetails(false);
 sileo.success({ title:'تم تحديث بيانات القضية' });
 } catch (error) {
 setDetailsSaveError(typeof error === 'string' && error ? error : 'تعذّر حفظ بيانات القضية. أعد المحاولة.');
 } finally {
 setSavingDetails(false);
 }
 };

 const handleSaveReferences = async () => {
 setSavingReferences(true);
 try {
 const updatedCase = await dispatch(updateCaseInternalRegulations({
 caseId: String(singleCase.id),
 internalRegulationIds: selectedRegulationIds,
 })).unwrap();
 dispatch(setSingleCase(updatedCase));
 sileo.success({ title:'تم تحديث اللوائح الداخلية للقضية' });
 } catch (error) {
 sileo.error({ title: typeof error ==='string' ? error :'تعذّر تحديث اللوائح الداخلية للقضية' });
 } finally {
 setSavingReferences(false);
 }
 };

 const fields = [
   { key: 'number', label: 'رقم القضية', value: singleCase.number },
   { key: 'court', label: 'المحكمة', value: singleCase.court },
   { key: 'clientName', label: 'اسم الموكل', value: singleCase.clientName },
   { key: 'apponentName', label: 'الخصم', value: singleCase.apponentName },
   { key: 'creationDate', label: 'تاريخ الإنشاء', value: toDateInputValue(singleCase.creationDate).replace(/-/g, '/') },
 ] as const;
 const regulationOptionIds = new Set(activeRegulations.map(regulation => regulation.id));

 return (
   <div className="office-case-data office-reference-fields">
     <section className="office-panel">
       <div className="office-panel-head">
         <h2 ref={factsHeadingRef} tabIndex={-1}>وقائع القضية</h2>
         <OfficeButton secondary onClick={onAddFact} disabled={caseUpdateBlocked}>إضافة واقعة</OfficeButton>
       </div>
       <div className="office-field-preview office-case-copy">{singleCase.facts || 'لا توجد وقائع مسجلة حتى الآن.'}</div>
     </section>
     <form className="office-panel" aria-labelledby="case-data-title" onSubmit={saveDetails}>
       <div className="office-panel-head">
         <h2 id="case-data-title">بيانات القضية</h2>
         <div className="flex flex-wrap gap-2">
           {isEditingDetails ? <>
             <OfficeButton secondary icon={X} disabled={savingDetails} onClick={() => {
               resetDetailsForm();
               setDetailsSaveError('');
               setIsEditingDetails(false);
             }}>إلغاء</OfficeButton>
             <OfficeButton type="submit" icon={Save} disabled={savingDetails || caseUpdateBlocked}>
               {savingDetails ? 'جارٍ الحفظ…' : 'حفظ بيانات القضية'}
             </OfficeButton>
           </> : <OfficeButton secondary icon={Pencil} onClick={() => setIsEditingDetails(true)}>
             تعديل بيانات القضية
           </OfficeButton>}
         </div>
       </div>
       {detailsSaveError && <div role="alert" className="office-case-details-save-error">{detailsSaveError}</div>}
       <div className="office-case-data-grid">
         {fields.map(({ key, label, value }) => (
           isEditingDetails ? <label className="office-field" key={key}>{label}
             <input type={key === 'creationDate' ? 'date' : 'text'} value={detailsForm[key]} disabled={savingDetails}
               onChange={event => setDetailsForm(current => ({ ...current, [key]: event.target.value }))}/>
           </label> : <div className="office-field" key={key}>
             <b>{label}</b><div className="office-field-preview">{value || '—'}</div>
           </div>
         ))}
         {isEditingDetails ? (
           <OfficeMultiSelect
             label="نوع القضية"
             labelPlacement="outside-top"
             variant="bordered"
             placeholder="اختر نوع القضية"
             isDisabled={savingDetails}
             selectedKeys={new Set(detailsForm.caseTypeIds)}
             onSelectionChange={keys => {
               const next = keys === 'all' ? caseType.map(type => String(type.id)) : Array.from(keys).map(String);
               setDetailsForm(current => ({ ...current, caseTypeIds: next }));
             }}
           >
             {caseType.map(type => <SelectItem key={String(type.id)}>{type.title}</SelectItem>)}
           </OfficeMultiSelect>
         ) : <div className="office-field">
           <b>نوع القضية</b><div className="office-field-preview">{singleCase.caseTypeName || '—'}</div>
         </div>}
       </div>
     </form>

     <section className="office-panel">
       <div className="office-panel-head"><h2>المراجع القانونية للقضية</h2></div>
       <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
         <div>
           <p>نوع القضية واللوائح الداخلية التي ستدخل في سياق التحليل.</p>
           <ul className="mt-3 flex flex-wrap gap-2">
             <li className="rounded-lg bg-[var(--office-soft)] px-3 py-1">{singleCase.caseTypeName || 'نوع القضية غير محدد'}</li>
             {linkedRegulations.map(regulation => (
               <li key={regulation.id} className="rounded-lg bg-[var(--office-soft)] px-3 py-1">
                 {regulation.title}{regulation.isActive ? '' : ' · مؤرشفة'}
               </li>
             ))}
           </ul>
           {linkedRegulations.length === 0 && <p className="mt-3">لا توجد لوائح داخلية مرتبطة.</p>}
         </div>
         <div className="office-case-references">
           <OfficeMultiSelect
             label="تحديث اللوائح الداخلية"
             labelPlacement="outside-top"
             variant="bordered"
             isLoading={internalRegulationsLoading === 'pending'}
             isDisabled={savingReferences || internalRegulationsLoading === 'pending'}
             selectedKeys={new Set(selectedRegulationIds.filter(id => regulationOptionIds.has(id)))}
             onSelectionChange={keys => {
               setSelectedRegulationIds(keys === 'all' ? [...regulationOptionIds] : Array.from(keys).map(String));
             }}
             placeholder="اختر اللوائح النشطة"
           >
             {activeRegulations.map(regulation => <SelectItem key={regulation.id}>{regulation.title}</SelectItem>)}
           </OfficeMultiSelect>
           <small>متاح {activeRegulations.length} من {internalRegulationsTotal || activeRegulations.length} لائحة داخلية.</small>
           <OfficeButton secondary icon={Save} disabled={savingReferences || internalRegulationsLoading === 'pending'}
             onClick={() => void handleSaveReferences()}>
             {savingReferences ? 'جارٍ الحفظ…' : 'حفظ المراجع'}
           </OfficeButton>
         </div>
       </div>
     </section>

     {[
       { title: 'وصف القضية', copy: singleCase.description, empty: 'لا يوجد وصف متاح حتى الآن.' },
       { title: 'الطلبات القانونية', copy: singleCase.legalClaims, empty: 'لا توجد طلبات قانونية مسجلة حتى الآن.' },
     ].map(({ title, copy, empty }) => (
       <section className="office-panel" key={title}>
         <h2>{title}</h2>
         <div className="office-field-preview office-case-copy">{copy || empty}</div>
       </section>
     ))}
   </div>
 );
};

export default CaseDetailsComponent;
