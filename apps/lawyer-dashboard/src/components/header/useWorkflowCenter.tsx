import { ListChecks, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { sileo } from 'sileo';
import api from '../../APIs/api';
import { notifyPointChange } from '../../APIs/pointChanges';
import { executionEvent, executionLabels, watching, type WorkflowExecution } from '../../hooks/useServerWorkflow';

export function useWorkflowCenter(owner?: string) {
  const [rows, setRows] = useState<WorkflowExecution[]>([]);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [state, setState] = useState('');
  const [limit, setLimit] = useState(30);
  const dialog = useRef<HTMLDialogElement>(null);
  const previous = useRef<WorkflowExecution[]>([]);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    if (!owner || document.hidden) return;
    const request = ++sequence.current;
    try {
      const { data } = await api.get<{ data: WorkflowExecution[] }>('/workflow-executions', { params: { search: search.trim() || undefined, state: state || undefined, limit } });
      if (request !== sequence.current) return;
      let changed = false;
      for (const row of data.data) {
        const before = previous.current.find(item => item.id === row.id);
        if (before?.points !== row.points || before?.pending !== row.pending) changed = true;
        if (before && before.state !== row.state && ['Completed', 'Failed', 'Review', 'WaitingForPoints'].includes(row.state)) {
          const title = row.title + ' · ' + executionLabels[row.state];
          if (row.state === 'Completed') sileo.success({ title });
          else sileo.info({ title });
        }
      }
      if (changed && previous.current.length) notifyPointChange();
      previous.current = data.data;
      setRows(data.data);
      setFailed(false);
    } catch { if (request === sequence.current) setFailed(true); }
  }, [owner, search, state, limit]);

  useEffect(() => {
    const requests = sequence;
    previous.current = [];
    setRows([]);
    void load();
    const timer = setInterval(load, 15000);
    document.addEventListener('visibilitychange', load);
    window.addEventListener(executionEvent, load);
    return () => {
      requests.current++;
      clearInterval(timer);
      window.removeEventListener(executionEvent, load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [load]);

  const count = rows.filter(row => watching(row) || row.state === 'Review').length;
  const trigger = <button type="button" title="المسارات" aria-label="متابعة المسارات" aria-haspopup="dialog"
    className="inline-flex items-center justify-center gap-1 rounded-full min-h-9 min-w-9 text-[var(--main-color)] bg-[var(--main-color)]/10 lg:px-3"
    onClick={() => { void load(); dialog.current?.showModal(); }}>
    <ListChecks size={18} /><span className="hidden xl:inline text-sm">المسارات</span>
    {count > 0 && <b>{count.toLocaleString('ar-EG')}</b>}
  </button>;
  const panel = <dialog dir="rtl" ref={dialog} className="workflow-center" aria-label="متابعة المسارات">
    <div className="flex items-center justify-between">
      <h2 className="font-bold text-lg">متابعة المسارات</h2>
      <button type="button" aria-label="إغلاق" onClick={() => dialog.current?.close()}><X size={22} /></button>
    </div>
    <div className="flex gap-2 my-3 flex-wrap">
      <input type="search" className="border rounded-lg p-2 grow min-w-0" placeholder="اسم القضية أو رقمها أو المسار" aria-label="بحث المسارات" value={search} onChange={e => setSearch(e.target.value)} />
      <select aria-label="تصفية الحالة" className="border rounded-lg p-2" value={state} onChange={e => setState(e.target.value)}>
        <option value="">كل الحالات</option>
        {Object.entries(executionLabels).filter(([s]) => s !== 'Ready').map(([s,label]) => <option key={s} value={s}>{label}</option>)}
      </select>
    </div>
    {failed ? <button type="button" onClick={load}>تعذّر التحديث. حاول مرة أخرى</button>
      : !rows.length && <p className="mt-4">{state || search ? 'لا توجد مسارات مطابقة.' : 'ستظهر هنا المسارات التي تشغّلها تلقائيًا.'}</p>}
    {rows.map(row => <Link key={row.id} to={'/cases/' + row.caseId + '/document-selection/' + row.workflow +
      (row.workflowId ? '?workflowId=' + row.workflowId : '')} onClick={() => dialog.current?.close()}>
      <strong>{row.title} · {row.caseTitle}</strong>
      <span>{executionLabels[row.state]} · {row.stepLabel} · {row.points.toLocaleString('ar-EG')} نقطة</span>
      {row.message && <small>{row.message}</small>}
    </Link>)}
    {rows.length === limit && limit < 500 && <button type="button" className="office-link" onClick={() => setLimit(n => Math.min(500, n + 30))}>عرض المزيد</button>}
  </dialog>;
  return { trigger, panel };
}
