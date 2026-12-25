import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { followUpLabel } from '../../components/office/followUpLabel';
import { FollowUpDate } from '../../components/office/FollowUpDate';
import { useOfficeReminders } from '../../hooks/useOfficeReminders';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Filter, Mail, Paperclip } from 'lucide-react';
import { sileo } from 'sileo';
import { OfficeButton, OfficeContext, OfficeHeader, OfficeSearch, OfficeTabs } from '../../components/office/OfficeUI';
import { OfficeRecordPicker, type OfficeOption } from '../../components/forms/OfficeRecordPicker';
import FormModal from '../../components/ui/form/FormModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import { useDirectorySearchParams } from '../../hooks/useDirectorySearchParams';
import usePageTitle from '../../hooks/usePageTitle';
import { normalizeCaseSearchText } from '../cases/caseSearch';
import api from '../../APIs/api';
import {
  PSP_STATUS_LABELS, PSP_TYPE_LABELS, thunkCreatePaper, thunkDeletePaper, thunkGetPapers,
  thunkUpdatePaper, thunkUploadPaperAttachment, type ProcessServerPaperStatus, type ProcessServerPaperType,
  type TCreatePSPPayload, type TProcessServerPaper,
} from '../../redux/processServerPapers/processServerPapersSlice';
import './ProcessServerPapersList.css';
import '../../components/office/OfficeRecordTable.css';

type Props = {
  scope?: 'all' | 'client' | 'case';
  clientId?: string;
  caseId?: string;
  title?: string;
};

type PaperForm = {
  id?: string;
  targetName: string;
  processServerName: string;
  servedDate: string;
  deliveryNumber: string;
  paperType: ProcessServerPaperType;
  otherPaperType: string;
  status: ProcessServerPaperStatus;
  notes: string;
  hasSavedDate?: boolean;
};

const filters = ['كل الأوراق', 'قيد التنفيذ', 'تم الإعلان', 'معاد'];

function formatCaseLink(paper: TProcessServerPaper) {
  return paper.case?.number ? 'قضية ' + paper.case.number : paper.case?.title || paper.caseTitle;
}

function paperTypeLabel(paper: TProcessServerPaper) {
  return paper.paperType === 99
    ? paper.customPaperTypeTitle || paper.otherPaperType || PSP_TYPE_LABELS[99]
    : PSP_TYPE_LABELS[paper.paperType];
}

function attachmentLink(path: string) {
  const base = new URL(api.defaults.baseURL || '/', window.location.origin);
  const result = new URL(path, base);
  return result.protocol === 'https:' || result.protocol === 'http:' ? result.href : undefined;
}

const ProcessServerPapersList = ({ scope = 'all', clientId, caseId, title = 'أوراق المحضرين' }: Props) => {
  usePageTitle(title);
  const dispatch = useAppDispatch();
  const { items, loading, mutationLoading, error } = useAppSelector(state => state.processServerPapers);
  const saving = mutationLoading === 'pending';
  const [params, updateParams] = useDirectorySearchParams();
  const requestedStatus = Number(params.get('status'));
  const statusTab = Number.isInteger(requestedStatus) && requestedStatus >= 0 && requestedStatus < filters.length ? requestedStatus : 0;
  const requestedType = params.get('type') ?? '';
  const typeFilter = Object.hasOwn(PSP_TYPE_LABELS, requestedType) ? requestedType : '';
  const search = params.get('q') ?? '';
  const reminders = useOfficeReminders('paperFollowUp');
  const selectedId = params.get('paper');
  const [form, setForm] = useState<PaperForm>();
  const [formClient, setFormClient] = useState<OfficeOption | null>(null);
  const [formCase, setFormCase] = useState<OfficeOption | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string>();
  const [formError, setFormError] = useState('');

  const loadPapers = useCallback(() => dispatch(thunkGetPapers({
    ...(scope === 'client' && clientId ? { clientId } : {}),
    ...(scope === 'case' && caseId ? { caseId } : {}),
  })), [caseId, clientId, dispatch, scope]);

  useEffect(() => {
    const request = loadPapers();
    return () => request.abort();
  }, [loadPapers]);

  const query = normalizeCaseSearchText(search);
  const filteredItems = items.filter(paper => {
    if (scope === 'client' && clientId && paper.clientId !== clientId) return false;
    if (scope === 'case' && caseId && paper.caseId !== caseId) return false;
    if (typeFilter && paper.paperType !== Number(typeFilter)) return false;
    if (statusTab && (statusTab === 1 ? paper.status > 2 : paper.status !== statusTab + 1)) return false;
    return !query || [paper.targetName, paper.deliveryNumber].some(value => normalizeCaseSearchText(value).includes(query));
  });

  const selected = filteredItems.find(paper => paper.id === selectedId) ?? filteredItems[0];
  const edited = form?.id ? items.find(paper => paper.id === form.id) : undefined;
  const href = edited?.attachmentUrl ? attachmentLink(edited.attachmentUrl) : undefined;

  function changeFilter(key: 'q' | 'status' | 'type', value: string) {
    updateParams(next => {
      if (value) next.set(key, value);
      else next.delete(key);
      next.delete('paper');
    }, key === 'q');
  }

  function selectPaper(id: string) {
    updateParams(next => next.set('paper', id), true);
  }

  function openCreate() {
    setFormError('');
    setFormClient(null);
    setFormCase(null);
    setForm({ targetName: '', processServerName: '', servedDate: '', deliveryNumber: '', paperType: 1,
      otherPaperType: '', status: 1, notes: '' });
  }

  function openEdit(paper: TProcessServerPaper) {
    selectPaper(paper.id);
    setFormError('');
    setForm({
      id: paper.id, targetName: paper.targetName, processServerName: paper.processServerName ?? '',
      deliveryNumber: paper.deliveryNumber ?? '', servedDate: paper.servedDate?.slice(0, 10) ?? '',
      paperType: paper.paperType, status: paper.status, notes: paper.notes ?? '',
      otherPaperType: paper.customPaperTypeTitle ?? paper.otherPaperType ?? '', hasSavedDate: Boolean(paper.servedDate),
    });
  }

  async function savePaper(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || saving) return;
    if (!form.targetName.trim() || (!form.id && !clientId && !formClient)) {
      setFormError(!form.targetName.trim() ? 'اكتب اسم المطلوب إعلانه.' : 'اختر الموكل أولًا.');
      return;
    }
    const payload: TCreatePSPPayload = {
      targetName: form.targetName.trim(),
      processServerName: form.processServerName.trim(),
      deliveryNumber: form.deliveryNumber.trim(),
      paperType: form.paperType,
      customPaperTypeTitle: form.paperType === 99 ? form.otherPaperType.trim() : '',
      otherPaperType: form.paperType === 99 ? form.otherPaperType.trim() : '',
      status: form.status,
      notes: form.notes.trim(),
      servedDate: form.servedDate || null,
    };
    try {
      const saved = form.id
        ? await dispatch(thunkUpdatePaper({ id: form.id, payload })).unwrap()
        : await dispatch(thunkCreatePaper({ ...payload, clientId: clientId || formClient?.id, caseId: caseId || formCase?.id })).unwrap();
      if (form.status > 2 && reminders.saved.has(saved.id)) reminders.local.save(saved.id);
      selectPaper(saved.id);
      setForm(undefined);
      sileo.success({ title: 'تم حفظ الورقة' });
    } catch (problem) {
      setFormError(typeof problem === 'string' ? problem : 'تعذّر حفظ الورقة.');
    }
  }

  async function uploadAttachment(id: string, file: File) {
    if (saving) return;
    setFormError('');
    try {
      await dispatch(thunkUploadPaperAttachment({ id, file })).unwrap();
      sileo.success({ title: 'تم رفع المرفق' });
    } catch (problem) {
      setFormError(typeof problem === 'string' ? problem : 'تعذّر رفع المرفق.');
    }
  }

  async function deletePaper() {
    if (!deleteTarget || saving) return;
    try {
      await dispatch(thunkDeletePaper({ id: deleteTarget })).unwrap();
      setDeleteTarget(undefined);
      setForm(undefined);
      sileo.success({ title: 'تم حذف الورقة' });
    } catch (problem) {
      throw new Error(typeof problem === 'string' && problem.trim() ? problem : 'تعذّر حذف الورقة. أعد المحاولة.', { cause: problem });
    }
  }

  return <>
    {scope === 'all' && <OfficeHeader title={title} trail="الموكلون والمتابعة"
      action={<OfficeButton className="paper-add" icon={ArrowLeft} onClick={openCreate}>إضافة ورقة</OfficeButton>}/>}
    <div className={scope === 'all' ? 'office-split paper-directory' : 'paper-directory'}>
      <section className="office-panel">
        {scope !== 'all' && <div className="office-panel-head">
          <h2>{title}</h2><OfficeButton icon={ArrowLeft} onClick={openCreate}>إضافة ورقة</OfficeButton>
        </div>}
        <div className="paper-directory-controls">
          <OfficeSearch label="ابحث برقم التسليم أو اسم المطلوب إعلانه" compactPlaceholder="رقم التسليم أو الاسم" value={search}
            onChange={value => changeFilter('q', value)}/>
          <div className="paper-filters">
            <details className="paper-filter-type" data-filtered={Boolean(typeFilter)}>
              <summary aria-label="فلترة حسب نوع الورقة" title="فلترة حسب نوع الورقة"><Filter size={17} strokeWidth={1.65} aria-hidden/></summary>
              <select aria-label="نوع الورقة" value={typeFilter} onChange={event => changeFilter('type', event.target.value)}>
                <option value="">كل الأنواع</option>
                {Object.entries(PSP_TYPE_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </details>
            <OfficeTabs labels={filters} active={statusTab} onChange={index => changeFilter('status', index === 0 ? '' : String(index))}/>
          </div>
        </div>
        {loading === 'pending' || loading === 'idle' ? <OfficePlaceholder variant="table" label="جارٍ تحميل أوراق المحضرين…" />
          : loading === 'failed' ? <button type="button" className="office-link" onClick={() => void loadPapers()}>
            {error || 'تعذّر تحميل الأوراق'} · إعادة المحاولة
          </button>
          : !filteredItems.length ? <div className="office-empty-state" role="status">
              <Mail size={30} aria-hidden/>
              <b>{query || statusTab || typeFilter ? 'لا توجد أوراق مطابقة للبحث أو الفلتر.' : 'لا توجد أوراق محضرين لعرضها.'}</b>
              <p>{query || statusTab || typeFilter ? 'جرّب البحث برقم التسليم أو تغيير الفلتر.' : 'أضف ورقة لتسجيل رقم التسليم ومتابعة حالة الإعلان.'}</p>
            </div>
          : <div className="office-table-scroll office-records paper-table-wrap">
            <table role="table" className="office-table office-record-table paper-table" aria-label="قائمة أوراق المحضرين">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">الورقة</th><th role="columnheader" scope="col">المطلوب إعلانه</th>
                <th role="columnheader" scope="col">رقم التسليم</th><th role="columnheader" scope="col">آخر حالة</th>
                <th role="columnheader" scope="col"><span className="sr-only">الإجراءات</span></th>
              </tr></thead>
              <tbody role="rowgroup">{filteredItems.map(paper => {
                const label = [paperTypeLabel(paper), formatCaseLink(paper)].filter(Boolean).join(' · ');
                return <tr role="row" key={paper.id}>
                  <td role="cell" className="office-record-name">
                    {scope === 'all' && <button type="button" className="paper-row-name paper-row-preview"
                      aria-pressed={selected?.id === paper.id} onClick={() => selectPaper(paper.id)}>{label}</button>}
                    <button type="button" className={scope === 'all' ? 'paper-row-name paper-row-mobile' : 'paper-row-name'}
                      onClick={() => openEdit(paper)}>{label}</button>
                  </td>
                  <td role="cell"><span className="office-record-label" aria-hidden>المطلوب إعلانه</span><span>{paper.targetName}</span></td>
                  <td role="cell"><span className="office-record-label" aria-hidden>رقم التسليم</span><bdi>{paper.deliveryNumber || '—'}</bdi></td>
                  <td role="cell"><span className="office-record-label" aria-hidden>آخر حالة</span>
                    <span className="paper-status" data-status={paper.status}>{PSP_STATUS_LABELS[paper.status]}</span>
                    {paper.status <= 2 && reminders.saved.has(paper.id) && <small className="block">{followUpLabel('paperFollowUp', reminders.saved.get(paper.id))}</small>}
                  </td>
                  <td role="cell" className="office-record-actions"><button type="button" className="paper-row-action" onClick={() => openEdit(paper)}>
                    تحديث الحالة <span className="office-table-arrow" aria-hidden>←</span>
                  </button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
      </section>
      {scope === 'all' && selected && <OfficeContext title="الورقة المختارة" icon={Mail} rows={[
        ['نوع الورقة', paperTypeLabel(selected)], ['رقم التسليم', selected.deliveryNumber], ['الطرف', selected.targetName],
      ]}>
        {selected.status <= 2 && <FollowUpDate key={selected.id} reminders={reminders} id={selected.id} kind="paperFollowUp"/>}
      </OfficeContext>}
    </div>
    {form && <FormModal isOpen appearance="office" size="3xl" title={form.id ? 'تحديث الحالة' : 'إضافة ورقة'}
      isDismissable={!saving} onClose={() => { if (!saving) setForm(undefined); }}>
      <form dir="rtl" className="office-save-facts office-reference-fields paper-form" onSubmit={savePaper}>
        {!form.id && <fieldset className="paper-form-grid" disabled={saving}>
          {!clientId && <OfficeRecordPicker resource="Client" label="الموكل" value={formClient} onChange={setFormClient}/>}
          {!caseId && <OfficeRecordPicker resource="Case" label="القضية (اختياري)" value={formCase} onChange={setFormCase}/>}
        </fieldset>}
        {edited?.caseId && <p>القضية المرتبطة · <Link className="office-link" to={'/cases/' + edited.caseId}
          onClick={() => setForm(undefined)}>
          {formatCaseLink(edited) || 'فتح القضية'}
        </Link></p>}
        <fieldset className="paper-form-grid" disabled={saving}>
          <label className="office-field">المطلوب إعلانه
            <input required value={form.targetName} onChange={event => setForm({ ...form, targetName: event.target.value })}/>
          </label>
          <label className="office-field">اسم المحضرين
            <input value={form.processServerName} onChange={event => setForm({ ...form, processServerName: event.target.value })}/>
          </label>
          <label className="office-field">نوع الورقة
            <select aria-label="نوع الورقة" value={form.paperType} onChange={event => setForm({ ...form, paperType: Number(event.target.value) as ProcessServerPaperType })}>
              {Object.entries(PSP_TYPE_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <label className="office-field">الحالة
            <select aria-label="الحالة" value={form.status} onChange={event => setForm({ ...form, status: Number(event.target.value) as ProcessServerPaperStatus })}>
              {Object.entries(PSP_STATUS_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          {form.paperType === 99 && <label className="office-field">اسم نوع الورقة
            <input required value={form.otherPaperType} onChange={event => setForm({ ...form, otherPaperType: event.target.value })}/>
          </label>}
          <label className="office-field">رقم التسليم
            <input value={form.deliveryNumber} onChange={event => setForm({ ...form, deliveryNumber: event.target.value })}/>
          </label>
          <label className="office-field">{form.status === 3 ? 'تاريخ الإعلان' : 'تاريخ التسليم'}
            <input type="date" required={form.status === 3 || form.hasSavedDate} value={form.servedDate}
              onChange={event => setForm({ ...form, servedDate: event.target.value })}/>
          </label>
          <label className="office-field paper-form-notes">ملاحظات
            <textarea rows={2} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })}/>
          </label>
        </fieldset>
        {edited && (href ? <a className="office-link" href={href} target="_blank" rel="noreferrer">فتح المرفق</a>
          : <label className="paper-attachment">
            <Paperclip size={16} aria-hidden/> رفع مرفق
            <input aria-label="رفع مرفق" type="file" accept="application/pdf,image/*" className="sr-only" disabled={saving}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void uploadAttachment(edited.id, file);
              }}/>
          </label>)}
        {formError && <p role="alert">{formError}</p>}
        <div className="office-save-actions">
          <OfficeButton type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ الورقة'}</OfficeButton>
          <OfficeButton secondary disabled={saving} onClick={() => setForm(undefined)}>إلغاء</OfficeButton>
          {edited && <button type="button" className="office-link paper-delete" disabled={saving}
            onClick={() => setDeleteTarget(edited.id)}>حذف الورقة</button>}
        </div>
      </form>
    </FormModal>}
    <ConfirmDialog isOpen={deleteTarget !== undefined} onClose={() => { if (!saving) setDeleteTarget(undefined); }}
      onConfirm={deletePaper} title="حذف ورقة المحضرين" description="هل أنت متأكد من حذف هذه الورقة؟ لا يمكن التراجع عن هذا الإجراء."
      confirmText="حذف" cancelText="إلغاء" isLoading={saving} danger/>
  </>;
};

export default ProcessServerPapersList;
