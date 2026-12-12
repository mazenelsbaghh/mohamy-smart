import { OfficeHeader, OfficeContext, OfficeButton, OfficeSearch, OfficeTextDivider } from '../../components/office/OfficeUI';
import { ArrowLeft, BookOpen } from 'lucide-react';
import { useDebouncedSearch } from '../../hooks/useDebouncedSearch';
import { useDirectorySearchParams } from '../../hooks/useDirectorySearchParams';
import { Button, Input, Switch, Textarea } from'@heroui/react';
import { Container } from'@mohamy/shared-ui';
import { useEffect, useState } from'react';
import { Archive, FileText, Pencil, Plus, RotateCcw, ScanText, Trash2, Upload, X } from 'lucide-react';
import { sileo } from'sileo';
import usePageTitle from'../../hooks/usePageTitle';
import { useAppDispatch, useAppSelector } from'../../hooks/reduxHooks';
import {
 archiveInternalRegulation,
 createInternalRegulationFromOcr,
 createInternalRegulation,
 fetchInternalRegulations,
 restoreInternalRegulation,
 updateInternalRegulation,
} from'../../redux/internalRegulations/internalRegulationsSlice';
import type { TInternalRegulation, TCreateInternalRegulationRequest } from'../../types/types';
import { OfficeRecordPicker, type OfficeOption } from '../../components/forms/OfficeRecordPicker';
import FormModal from '../../components/ui/form/FormModal';
import api from '../../APIs/api';
import { axiosErrorHandler } from '@mohamy/shared-api';
import './LegalLibrary.css';

const emptyForm: TCreateInternalRegulationRequest = {
 title:'',
 regulationNumber:'',
 issuingAuthority:'',
 summary:'',
 content:'',
};

const dateFormatter = new Intl.DateTimeFormat('ar-EG', {
 year:'numeric',
 month:'short',
 day:'numeric',
});

const formatFileSize = (size: number) => {
 if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} ك.ب`;
 return `${(size / (1024 * 1024)).toFixed(1)} م.ب`;
};

const InternalRegulationsPage = () => {
 usePageTitle('اللوائح الداخلية');
 const dispatch = useAppDispatch();
 const { regulations, totalPages, loading, saving, ocrSaving, error } = useAppSelector((state) => state.internalRegulations);
 const [params, updateParams] = useDirectorySearchParams();
 const search = params.get('q') ?? '';
 const requestedPage = Number(params.get('page'));
 const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
 const includeArchived = params.get('archived') === '1';
 const term = useDebouncedSearch(search);
 const isSearchCurrent = term === search.trim();
 const [refreshVersion, setRefreshVersion] = useState(0);
 const [editing, setEditing] = useState<TInternalRegulation | null>(null);
 const [form, setForm] = useState<TCreateInternalRegulationRequest>(emptyForm);
 const [ocrFiles, setOcrFiles] = useState<File[]>([]);

 useEffect(() => {
 if (!isSearchCurrent) return;
 let current = true;
 const request = dispatch(fetchInternalRegulations({ search: term, includeArchived, page, pageSize: 25 }));
 void request.then(action => {
   if (!current || !fetchInternalRegulations.fulfilled.match(action)) return;
   const lastPage = Math.max(1, action.payload.totalPages);
   if (page <= lastPage) return;
   updateParams(next => {
     if (Number(next.get('page')) !== page || (next.get('q') ?? '').trim() !== term ||
       (next.get('archived') === '1') !== includeArchived) return;
     if (lastPage > 1) next.set('page', String(lastPage));
     else next.delete('page');
   }, true);
 });
 return () => { current = false; request.abort(); };
 }, [dispatch, isSearchCurrent, term, includeArchived, page, refreshVersion, updateParams]);


 const [showEditor,setShowEditor]=useState(false);
 const [selectedId,setSelectedId]=useState<string | null>(null);
 const [showText, setShowText] = useState(false);
 const [linking, setLinking] = useState<{ regulation: TInternalRegulation; fromText: boolean }>();
 const [linkedCase, setLinkedCase] = useState<OfficeOption | null>(null);
 const [savingLink, setSavingLink] = useState(false);
 const [linkError, setLinkError] = useState('');
 const isListLoading = !isSearchCurrent || loading === 'pending' || loading === 'idle';
 const visibleRegulations = isListLoading || loading === 'failed'
   ? [] : regulations.filter(item => includeArchived || item.isActive);
 const selected = visibleRegulations.find(item => item.id === selectedId) ?? visibleRegulations[0];
 const viewed = showText ? visibleRegulations.find(item => item.id === selectedId) : undefined;

 const changeSearch = (value: string) => updateParams(next => {
   if (value) next.set('q', value);
   else next.delete('q');
   next.delete('page');
 }, true);

 const changeArchived = (value: boolean) => updateParams(next => {
   if (value) next.set('archived', '1');
   else next.delete('archived');
   next.delete('page');
 });

 const changePage = (value: number) => updateParams(next => {
   if (value > 1) next.set('page', String(value));
   else next.delete('page');
 });

 const openLink = (regulation: TInternalRegulation, fromText = false) => {
   setLinkedCase(null);
   setLinkError('');
   setLinking({ regulation, fromText });
   if (fromText) setShowText(false);
 };

 const closeLink = () => {
   if (savingLink) return;
   if (linking?.fromText) setShowText(true);
   setLinking(undefined);
 };

 async function linkToCase(event: React.FormEvent<HTMLFormElement>) {
   event.preventDefault();
   if (!linking || !linkedCase || savingLink) return;
   setSavingLink(true);
   setLinkError('');
   try {
     await api.put('/Case/' + linkedCase.id + '/internal-regulations/' + linking.regulation.id);
     setLinking(undefined);
     sileo.success({ title: 'تم ربط اللائحة بالقضية' });
   } catch (error) {
     setLinkError(axiosErrorHandler(error));
   } finally {
     setSavingLink(false);
   }
 }
 const resetForm = () => {
 setShowEditor(false);
 setEditing(null);
 setForm(emptyForm);
 setOcrFiles([]);
 };

 const fillForm = (item: TInternalRegulation) => {
 setShowEditor(true);
 setEditing(item);
 setForm({
 title: item.title,
 regulationNumber: item.regulationNumber ??'',
 issuingAuthority: item.issuingAuthority ??'',
 summary: item.summary ??'',
 content: item.content,
 });
 };

 const handleSubmit = async () => {
 if (!form.title.trim() || !form.content.trim()) {
 sileo.error({ title:'عنوان اللائحة ونصها مطلوبان' });
 return;
 }

 try {
 if (editing) {
 await dispatch(updateInternalRegulation({
 id: editing.id,
 request: {
 ...form,
 isActive: editing.isActive,
 },
 })).unwrap();
 sileo.success({ title:'تم تحديث اللائحة الداخلية' });
 } else {
 await dispatch(createInternalRegulation(form)).unwrap();
 sileo.success({ title:'تم حفظ اللائحة الداخلية' });
 }
 resetForm();
 } catch (error) {
 sileo.error({ title: typeof error ==='string' ? error :'تعذّر حفظ اللائحة الداخلية' });
 }
 };

 const handleOcrFilesChange = (files: FileList | null) => {
 if (!files || files.length === 0) return;
 setOcrFiles(Array.from(files));
 };

 const handleCreateFromOcr = async () => {
 if (editing) {
 sileo.error({ title:'ألغِ التعديل الحالي قبل إنشاء لائحة من ملف' });
 return;
 }
 if (!form.title.trim()) {
 sileo.error({ title:'اكتب عنوان اللائحة قبل استخراج النص' });
 return;
 }
 if (ocrFiles.length === 0) {
 sileo.error({ title:'ارفع ملف PDF أو صورة للائحة الداخلية' });
 return;
 }

 try {
 await dispatch(createInternalRegulationFromOcr({
 title: form.title,
 regulationNumber: form.regulationNumber,
 issuingAuthority: form.issuingAuthority,
 summary: form.summary,
 files: ocrFiles,
 })).unwrap();
 sileo.success({ title:'تم استخراج النص وحفظ اللائحة الداخلية' });
 resetForm();
 } catch (error) {
 sileo.error({ title: typeof error ==='string' ? error :'تعذّر استخراج وحفظ اللائحة الداخلية' });
 }
 };

 const handleArchiveToggle = async (item: TInternalRegulation) => {
 try {
 if (item.isActive) {
 await dispatch(archiveInternalRegulation(item.id)).unwrap();
 if (!includeArchived) setShowText(false);
 sileo.success({ title:'تم أرشفة اللائحة الداخلية' });
 } else {
 await dispatch(restoreInternalRegulation(item.id)).unwrap();
 sileo.success({ title:'تم استعادة اللائحة الداخلية' });
 }
 } catch (error) {
 sileo.error({ title: typeof error ==='string' ? error :'تعذّر تغيير حالة اللائحة' });
 }
 };

 return (
 <section className="office-library-records office-regulations office-reference-frame pb-10" dir="rtl">
 <Container>
 <OfficeHeader title="اللوائح الداخلية" trail="أدوات المكتب" action={<OfficeButton className="office-library-create" icon={showEditor ? X : ArrowLeft} secondary={showEditor} onClick={()=>{resetForm();setShowEditor(!showEditor)}}>{showEditor?'إغلاق':'إضافة لائحة'}</OfficeButton>}/>

 {showEditor && <form
 className="office-panel office-reference-fields mb-4 flex flex-col gap-4"
 data-compact-guidance
 onSubmit={(event) => {
 event.preventDefault();
 void handleSubmit();
 }}
 >
 <div className="flex items-start justify-between gap-3">
 <div>
 <h2 className="text-base font-bold text-[var(--title-color)]">
 {editing ?'تعديل لائحة داخلية' :'إضافة لائحة داخلية'}
 </h2>
 <p className="text-xs app-text-muted mt-1">احفظ النص القانوني لاستخدامه لاحقاً داخل القضايا</p>
 </div>
 {editing && (
 <Button isIconOnly variant="light" aria-label="إلغاء التعديل" onPress={resetForm}>
 <X size={18} />
 </Button>
 )}
 </div>

 <Input
 label="عنوان اللائحة"
 variant="bordered"
 value={form.title}
 onValueChange={(value) => setForm((current) => ({ ...current, title: value }))}
 isRequired
 />
 <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
 <Input
 label="رقم اللائحة"
 variant="bordered"
 value={form.regulationNumber ??''}
 onValueChange={(value) => setForm((current) => ({ ...current, regulationNumber: value }))}
 />
 <Input
 label="جهة الإصدار"
 variant="bordered"
 value={form.issuingAuthority ??''}
 onValueChange={(value) => setForm((current) => ({ ...current, issuingAuthority: value }))}
 />
 </div>
 <Textarea
 label="ملخص مختصر"
 variant="bordered"
 minRows={2}
 value={form.summary ??''}
 onValueChange={(value) => setForm((current) => ({ ...current, summary: value }))}
 />
 <div className="app-surface-soft border app-border rounded-lg p-4 flex flex-col gap-3">
 <div className="flex items-start justify-between gap-3">
 <div>
 <p className="text-sm font-bold text-[var(--title-color)] flex items-center gap-2">
 <ScanText size={17} />
 OCR للائحة
 </p>
 <p className="text-xs app-text-muted mt-1">PDF أو صور، وسيتم حفظ الصفحات باسم اللائحة.</p>
 </div>
 <FileText size={20} className="text-[var(--main-color)] shrink-0" />
 </div>

 <input
 id="internal-regulation-ocr-files"
 type="file"
 className="sr-only"
 accept="image/png,image/jpeg,image/jpg,image/webp,application/pdf"
 multiple
 onChange={(event) => {
 handleOcrFilesChange(event.currentTarget.files);
 event.currentTarget.value ='';
 }}
 />
 <label
 htmlFor="internal-regulation-ocr-files"
 className="min-h-16 border border-dashed app-border rounded-lg px-4 py-3 flex items-center justify-center gap-2 text-sm font-bold text-[var(--title-color)] cursor-pointer hover:bg-[var(--surface-muted)] transition-colors"
 >
 <Upload size={18} />
 اختر ملف اللائحة
 </label>

 {ocrFiles.length > 0 && (
 <div className="flex flex-col gap-2">
 {ocrFiles.map((file) => (
 <div key={`${file.name}-${file.size}-${file.lastModified}`} className="flex items-center justify-between gap-3 rounded-md border app-border bg-[var(--surface-color)] px-3 py-2">
 <div className="min-w-0">
 <p className="text-xs font-bold text-[var(--title-color)] truncate">{file.name}</p>
 <p className="text-[11px] app-text-muted">{formatFileSize(file.size)}</p>
 </div>
 <Button isIconOnly size="sm" variant="light" aria-label="حذف الملف" onPress={() => setOcrFiles((current) => current.filter((item) => item !== file))}>
 <Trash2 size={15} />
 </Button>
 </div>
 ))}
 </div>
 )}

 <Button
 type="button"
 variant="flat"
 color="primary"
 className="font-bold"
 isLoading={ocrSaving}
 isDisabled={saving || ocrSaving || !!editing}
 startContent={!ocrSaving ? <ScanText size={17} /> : undefined}
 onPress={() => void handleCreateFromOcr()}
 >
 استخراج وحفظ كل الصفحات
 </Button>
 {editing && (
 <p className="text-[11px] app-text-muted">استخراج OCR ينشئ لائحة جديدة. ألغِ التعديل الحالي أولًا.</p>
 )}
 </div>
 <Textarea
 label="نص اللائحة الداخلية"
 variant="bordered"
 minRows={8}
 value={form.content}
 onValueChange={(value) => setForm((current) => ({ ...current, content: value }))}
 isRequired
 />
 <Button
 color="primary"
 type="submit"
 className="text-white font-bold"
 isLoading={saving}
 startContent={!saving ? <Plus size={18} /> : undefined}
 >
 {editing ?'حفظ التعديلات' :'حفظ اللائحة'}
 </Button>
 </form>}
 <div className="office-split"><section className="office-panel">
 <OfficeSearch label="ابحث بعنوان اللائحة أو رقمها" compactPlaceholder="عنوان اللائحة أو رقمها" value={search} onChange={changeSearch}/>
 <section className="office-regulation-list">
 <div className="office-panel-head"><h2>لوائح المكتب</h2>
 <div className="office-regulation-archive-control" data-visible={includeArchived || (!isListLoading && loading === 'succeeded' && visibleRegulations.length === 0)}>
   <Switch size="sm" isSelected={includeArchived} onValueChange={changeArchived}>عرض المؤرشفة</Switch>
 </div>
 </div>

 {isListLoading && (
 <div role="status" className="app-surface border app-border rounded-xl p-6 text-center text-sm app-text-muted">
 جارٍ تحميل اللوائح الداخلية…
 </div>
 )}

 {!isListLoading && loading === 'failed' && <button type="button" className="office-link"
 onClick={() => setRefreshVersion(version => version + 1)}>
 {error || 'تعذّر تحميل اللوائح'} · إعادة المحاولة
 </button>}
 {!isListLoading && loading ==='succeeded' && visibleRegulations.length === 0 && (
 <div className="office-empty-state" role="status">
 <BookOpen size={30} aria-hidden/>
 <p className="text-base font-bold text-[var(--title-color)]">{term ? 'لا توجد لوائح تطابق البحث' : 'لا توجد لوائح للعرض'}</p>
 <p className="text-sm app-text-muted mt-1">
   {term ? 'جرّب البحث بجزء من العنوان أو برقم اللائحة.' : 'أضف أول لائحة لاستخدامها مع القضايا والتحليل القانوني.'}
 </p>
 </div>
 )}

 {visibleRegulations.map(item => <div key={item.id} className="office-list-line office-regulation-row">
   <div><b>{item.title}{item.regulationNumber ? ' · ' + item.regulationNumber : ''}</b>
     <small>{item.issuingAuthority ? (
       <>الجهة المصدرة<OfficeTextDivider />{item.issuingAuthority}</>
     ) : 'جهة الإصدار غير مسجّلة'}</small></div>
   <OfficeButton secondary aria-haspopup="dialog" onClick={() => { setSelectedId(item.id); setShowText(true); }}>فتح اللائحة</OfficeButton>
 </div>)}
 </section>
 </section>
 {selected && <OfficeContext title="اللائحة المختارة" icon={BookOpen} rows={[['اللائحة',selected.title],['الرقم',selected.regulationNumber],['الجهة المصدرة',selected.issuingAuthority]]}>
   <OfficeButton secondary disabled={!selected.isActive} onClick={() => openLink(selected)}>ربط بقضية</OfficeButton>
 </OfficeContext>}</div>
 {viewed && <FormModal isOpen appearance="office" className="office-regulation-reader" title={viewed.title} onClose={() => setShowText(false)}>
   <div dir="rtl" className="office-save-facts">
     <p className="whitespace-pre-wrap">{viewed.content}</p>
     <small>أضيفت في {dateFormatter.format(new Date(viewed.createdAtUtc))}</small>
     <div className="office-save-actions">
       {viewed.isActive && <OfficeButton onClick={() => openLink(viewed, true)}>ربط بقضية</OfficeButton>}
       <OfficeButton secondary icon={Pencil} onClick={() => { setShowText(false); fillForm(viewed); }}>تعديل اللائحة</OfficeButton>
       <OfficeButton secondary icon={viewed.isActive ? Archive : RotateCcw}
         onClick={() => void handleArchiveToggle(viewed)}>{viewed.isActive ? 'أرشفة' : 'استعادة'}</OfficeButton>
     </div>
   </div>
 </FormModal>}
 {linking && <FormModal isOpen appearance="office" className="office-regulation-reader" title="ربط اللائحة بقضية" subtitle={linking.regulation.title}
   isDismissable={!savingLink} onClose={closeLink}>
   <form dir="rtl" className="office-save-facts office-reference-fields" onSubmit={linkToCase}>
     <fieldset disabled={savingLink}>
       <OfficeRecordPicker resource="Case" label="القضية" value={linkedCase}
         onChange={value => { setLinkedCase(value); setLinkError(''); }}/>
     </fieldset>
     {linkError && <p role="alert">{linkError}</p>}
     <div className="office-save-actions">
       <OfficeButton type="submit" disabled={!linkedCase || savingLink}>{savingLink ? 'جارٍ الربط…' : 'ربط اللائحة'}</OfficeButton>
       <OfficeButton secondary disabled={savingLink} onClick={closeLink}>رجوع</OfficeButton>
     </div>
   </form>
 </FormModal>}
 {totalPages > 1 && <nav aria-label="صفحات اللوائح" className="flex gap-3 justify-center py-3"><button disabled={isListLoading || loading === 'failed' || page <= 1} onClick={() => changePage(page - 1)}>السابق</button>
 <span>{page} / {totalPages}</span><button disabled={isListLoading || loading === 'failed' || page >= totalPages} onClick={() => changePage(page + 1)}>التالي</button></nav>}
 </Container>
 </section>
 );
};

export default InternalRegulationsPage;
