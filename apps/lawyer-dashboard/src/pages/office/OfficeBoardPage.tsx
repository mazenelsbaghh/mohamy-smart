import { printOffice } from './officePrint';
import { AccessNotice } from './OfficeAccessProvider';
import { useOfficeAccess } from './useOfficeAccess';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useMemo, useReducer, useState } from 'react';
import { SessionOutcome } from './SessionOutcome';
import { DayTools } from './DayTools';
import OfficeReport from './OfficeReport';
import Register from './Register';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Plus, RefreshCw } from 'lucide-react';
import TaskActions from './TaskActions';
import { useOfficeData } from '../../hooks/useOfficeData';
import usePageTitle from '../../hooks/usePageTitle';
import { OfficeButton, OfficeHeader, OfficeHomeTrail, OfficeSearch } from '../../components/office/OfficeUI';
import { normalizeCaseSearchText } from '../cases/caseSearch';
import TaskDialog, { type TaskSeed } from './TaskDialog';
import { dateLabel, missing, numberLabel, officeQueue, queueGroups, type Activity, type Board, type QueueItem } from './officeQueue';
import './OfficeBoard.css';

function History({ revision }: { revision: number }) {
  const [page, setPage] = useState(1);
  const response = useOfficeData<Activity[]>('history?page=' + page, revision);
  const items = response?.data;
  return <section className="ops-history office-panel">
    <h2>سجل نشاط حسابك</h2>
    {!response ? <OfficePlaceholder label="جارٍ التحميل…" /> : !items ? <p role="alert">تعذّر تحميل السجل. حدّث الصفحة للمحاولة تاني.</p>
      : !items.length ? <p>لا توجد إجراءات أخرى.</p> : items.map(a =>
        <div key={a.id}>
          <strong>{a.operation} · {a.resource}</strong> {a.label}
          <time dateTime={a.occurredAt}>{new Date(a.occurredAt).toLocaleString('ar-EG', {
            timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short',
          })}</time>
        </div>)}
    <nav aria-label="صفحات سجل النشاط">
      {page > 1 && <button className="office-link" onClick={() => setPage(page - 1)}>الأحدث</button>}
      {items?.length === 30 && <button className="office-link" onClick={() => setPage(page + 1)}>الأقدم</button>}
    </nav>
  </section>;
}

function Row({ row, refresh }: { row: QueueItem; refresh: () => void }) {
  const { canWrite } = useOfficeAccess();
  return <article className="ops-row">
    <div>
      <div className="ops-meta">{row.kind} · {dateLabel(row.day)} {row.time && <bdi>{row.time}</bdi>}</div>
      <h3>{row.title}</h3>
      {row.conflict && <strong className="ops-warning">الموعد متداخل مع موعد تاني</strong>}
      {row.caseName && row.task && row.href ? <Link className="office-link" to={row.href}>{row.caseName} <ArrowLeft size={15} aria-hidden/></Link>
        : row.caseName && <p>{row.caseName}</p>}
      {row.note && <p>{row.note}</p>}
      {row.href && row.task && !row.caseName && <Link className="office-link" to={row.href}>فتح القضية <ArrowLeft size={15} aria-hidden/></Link>}
    </div>
    {row.sessionId && <SessionOutcome row={row} saved={refresh}/>}
    {row.sessionId && canWrite ? null : row.task ? <TaskActions task={row.task} refresh={refresh}/> : row.href &&
      <Link className="office-link" to={row.href}>{!canWrite && row.action ? "فتح السجل" : row.action ?? (row.href.startsWith('/agenda') ? 'فتح الأجندة' : 'متابعة')}<ArrowLeft size={16} aria-hidden/></Link>}
  </article>;
}

function Queue({ board: initial, initialRows, revision, refresh, create }: { initialRows:QueueItem[]; revision:number;board: Board; refresh: () => void; create: (seed: TaskSeed) => void }) {
  const [query, search] = useState('');
  const [deadlines, setDeadlines] = useState(false);
  const { canWrite } = useOfficeAccess();
  const [params] = useSearchParams();
  const [tasksOnly, setTasksOnly] = useState(params.get('tasks') === '1');
  const [filter, setFilter] = useState<number | undefined>(() => {
    const k = ['late','today','tomorrow','future','done','review'].indexOf(params.get('day') ?? '');
    return k < 0 ? undefined : k;
  });
  const q = normalizeCaseSearchText(query);
  const [page, setPage] = useState(1);
  const [limit, expand] = useState(40);
  const fullSearch = !!q || deadlines;
  const compact = initial.completedCount != null;
  const section = filter === 4 ? 'completed' : filter === 5 ? 'gaps' : '';
  const count = (filter === 4 ? initial.completedCount : initial.gapCount) || 0;
  const pages = Math.max(1, Math.ceil(count/40));
  const current = Math.min(page, pages);
  const archive = useOfficeData<Board['tasks'] | Board['gaps']>(
    compact && !fullSearch && section && count ? 'archive/'+section+'?page='+current : '', revision);
  const full = useOfficeData<Board>(compact && fullSearch ? 'board' : '', revision);
  const waiting = compact && (fullSearch ? !full : !!section && !!count && !archive);
  const failedArchive = (full && !full.data?.today) || (archive && !Array.isArray(archive.data));
  const board = useMemo(()=> {
    if(full?.data?.today) return full.data;
    if(!Array.isArray(archive?.data))return initial;
    return section==='completed' ? {...initial,tasks:[...initial.tasks,...archive.data as Board['tasks']]} :
      {...initial,gaps:archive.data as Board['gaps']};
  },[initial,archive?.data,full?.data,section]);
  const matches = (text: string) => normalizeCaseSearchText(text).includes(q);
  const rows = useMemo(() => board === initial ? initialRows : officeQueue(board), [initial,initialRows,board]);
  const groups = queueGroups(rows.filter(r => (!tasksOnly || !!r.task) && (!deadlines || r.task?.isDeadline) && matches([r.title, r.note, r.caseName, r.kind].join(' '))), board.today);
  const failed = board.failedPapers.filter(p => matches(['تعذّر الإعلان', p.target, p.number].join(' ')));
  const gaps = board.gaps.filter(g => matches(g.title + ' ' + g.number + ' ' + missing(g)));
  const visible = groups.map((g, index) => ({ ...g, index })).filter(g => g.rows.length && (filter == null ? !!q || g.index < 4 : filter === g.index));
  const showFailed = !tasksOnly && !deadlines && !!failed.length && (filter === 5 || (filter == null && !!q));
  const showGaps = !tasksOnly && !deadlines && !!gaps.length && (filter === 5 || (filter == null && !!q));

  const priority = [1, 0, 2, 3, 4];
  const due = (board.dues ?? []).filter(row => row.balance != null && row.day <= board.today);
  return <div className="ops-content">
    <div className="ops-totals" aria-label="ملخص المتابعات">
      {[1,0,2].map(i => <button type="button" key={i} aria-pressed={filter === i}
        onClick={() => setFilter(filter === i ? undefined : i)}>
        {groups[i].name}<strong>{numberLabel(groups[i].rows.length)}</strong>
      </button>)}
      <Link to="/office?view=collections">مستحق حتى اليوم<strong>{numberLabel(due.reduce((n,d) => n + Math.round(d.balance! * 100), 0)/100)} ج.م</strong></Link>
    </div>
    <section className="office-panel ops-list" aria-label="قائمة المتابعة">
      <div className="reg-header">
        <h2>قائمة المتابعة</h2>
        <button type="button" className="office-link" onClick={()=>{
          const day = queueGroups(initialRows,initial.today);
          printOffice('تقرير يوم المكتب',dateLabel(initial.today),'المتأخر واليوم والغد لكل المكتب قبل تصفية البحث',
            [0,1,2].map(i=>({title:day[i].name,headers:['اليوم','الوقت','النوع','المطلوب','الملف أو الموكل'],
            rows:day[i].rows.map(r=>[dateLabel(r.day),r.time||'—',r.kind,r.title,r.caseName||'—'])})));
        }}>طباعة تقرير اليوم</button>
      </div>
      {canWrite && !initial.completedCount && !initial.gapCount && !rows.length && !board.gaps.length && !board.failedPapers.length && <div className="ops-summary mb-4">
        <h2>ابدأ يومك</h2><div className="ops-actions">
          <Link className="office-link" to="/clients?add=1">١ أضف موكلًا</Link>
          <Link className="office-link" to="/documents">٢ افتح قضية</Link>
          <Link className="office-link" to="/agenda?add=1">٣ سجّل جلسة</Link>
        </div></div>}
      <OfficeSearch label="ابحث باسم المهمة أو القضية أو الموعد" value={query} onChange={value=>{search(value); setPage(1); expand(40); setFilter(undefined);}}/>
      {tasksOnly && <button type="button" className="office-link" onClick={() => setTasksOnly(false)}>المهام فقط · إظهار كل المتابعات</button>}
      {rows.some(r=>r.task?.isDeadline) && <label><input type="checkbox" checked={deadlines} onChange={e => {setDeadlines(e.target.checked);setFilter(undefined);}}/> المواعيد القانونية فقط</label>}
      <div className="ops-filters">
        <button aria-pressed={filter === undefined} onClick={() => setFilter(undefined)}>{q ? 'كل النتائج' : 'المفتوح'}</button>
        {[3,4,5].map(i => <button key={i} disabled={(tasksOnly || deadlines) && i===5} aria-pressed={filter === i} onClick={() => { setPage(1);setFilter(i); }}>
          {groups[i]?.name ?? 'للمراجعة'} <b>{numberLabel(!fullSearch && compact && i>3 ? (i===4?initial.completedCount!:initial.gapCount!+failed.length) : groups[i]?.rows.length ?? gaps.length + failed.length)}</b>
        </button>)}
      </div>
      {waiting ? <OfficePlaceholder label="نتائج المتابعة"/> : failedArchive ?
        <button type="button" className="office-link" onClick={refresh}>تعذّر تحميل القائمة · إعادة المحاولة</button> : <>
      {!visible.length && !showGaps && !showFailed && <p className="py-6" role="status">{q ? 'لا توجد نتائج مطابقة.' : 'لا توجد بنود في هذه القائمة.'}</p>}
      {showFailed && <section data-group="0">
        <h2>تعذّر الإعلان <span>{numberLabel(failed.length)}</span></h2>
        {failed.slice(0,limit).map(p => <article className="ops-row" key={p.id}>
          <div><h3>{p.target}</h3>{p.number && <p>رقم التسليم · {p.number}</p>}</div>
          <Link className="office-link" to={'/process-server-papers?paper=' + p.id}>مراجعة الورقة <ArrowLeft size={16} aria-hidden/></Link>
        </article>)}
      </section>}
      {visible.sort((a,b) => priority.indexOf(a.index) - priority.indexOf(b.index)).map(group => <section key={group.name} data-group={group.index}>
        <h2>{group.name} <span>{numberLabel(group.rows.length)}</span></h2>
        {group.rows.slice(0,limit).map(row => <Row key={row.key} row={row} refresh={refresh}/>)}
      </section>)}
      {showGaps && <section>
        <h2>نواقص الملفات <span>{numberLabel(gaps.length)}</span></h2>
        {gaps.slice(0,limit).map(gap => <article className="ops-row" key={gap.id}>
          <div><h3><Link to={'/cases/' + gap.id}>{gap.title} · {gap.number}</Link></h3><p>{missing(gap)}</p></div>
          <div className="ops-actions">
            <Link className="office-link" to={'/cases/' + gap.id}>فتح الملف</Link>
            {canWrite && <OfficeButton secondary onClick={() => create({ file: { id: gap.id, label: gap.title }, title: 'متابعة ' + missing(gap) })}>إضافة مهمة</OfficeButton>}
          </div>
        </article>)}
      </section>}
      {(visible.some(g=>g.rows.length>limit) || (showFailed && failed.length>limit) || (showGaps && gaps.length>limit)) &&
        <OfficeButton secondary onClick={()=>expand(n=>n+30)}>المزيد من النتائج</OfficeButton>}
      {!fullSearch && compact && section && pages>1 && <nav className="ops-actions" aria-label="صفحات السجل">
        <OfficeButton secondary disabled={current<=1} onClick={()=>{setPage(current-1);expand(40);}}>السابق</OfficeButton>
        <span>{numberLabel(current)} من {numberLabel(pages)}</span>
        <OfficeButton secondary disabled={current>=pages} onClick={()=>{setPage(current+1);expand(40);}}>التالي</OfficeButton>
      </nav>}
      </>}
    </section>
  </div>;
}

function DayBoard({ revision, refresh, seed, create }: {revision:number; refresh:()=>void; seed?:TaskSeed; create:(s?:TaskSeed)=>void}) {
  const { canWrite } = useOfficeAccess();
  const [params] = useSearchParams();
  const [idle, setIdle] = useState(30);
  const response = useOfficeData<Board>('board?compact=true&idleDays=' + idle, revision);
  const board = response?.data;
  const rows = useMemo(() => board?.today ? officeQueue(board) : [], [board]);
  return <>
    {!response ? <OfficePlaceholder label="ترتيب المتابعات" /> : !board?.today ?
      <p role="alert">تعذّر تحميل المتابعات. <button className="office-link" onClick={refresh}>إعادة المحاولة</button></p> :
      <div className="ops-grid" aria-busy={response.loading}>
        <div className="ops-content">
          <Queue initialRows={rows} revision={revision} key={params.toString()} board={board} refresh={refresh} create={create}/>
          <DayTools rows={rows} refresh={refresh}/>
          <section className="office-panel ops-stale">
            <div className="reg-header"><h2>قضايا بدون نشاط حديث</h2>
              <select aria-label="مدة عدم النشاط" value={idle} onChange={e => setIdle(Number(e.target.value))}>
                {[14,30,60,90].map(n => <option key={n} value={n}>{numberLabel(n)} يوم</option>)}
              </select>
            </div>
            <p className="ops-meta">حسب آخر تعديل للملف أو مرفق أو مهمة أو موعد أو تواصل مرتبط.</p>
            {!board.stale?.length && <p>لا توجد قضايا مطابقة.</p>}
            {board.stale?.map(c => <article key={c.id} className="ops-row">
              <div><Link className="office-link" to={'/cases/' + c.id}>{c.title} · {c.number}</Link>
                <p>آخر نشاط · {dateLabel(c.last)}</p></div>
              {canWrite && <OfficeButton secondary onClick={() => create({file:{id:c.id, label:c.title}, title:'مراجعة آخر إجراء بالقضية'})}>إضافة متابعة</OfficeButton>}
            </article>)}
          </section>
        </div>
        <aside>
          <section className="ops-summary">
            <h2><CalendarDays size={20} aria-hidden/>{dateLabel(board.today)}</h2>
            <p>مواعيد ٧ أيام من اليوم بتوقيت القاهرة، وأي موعد سابق لم تُحدّث حالته.</p>
            <Link to="/agenda" className="office-link">الأجندة الكاملة <ArrowLeft size={16} aria-hidden/></Link>
          </section>
          <section className="office-panel ops-money">
            <h2>حسابات الشهر</h2>
            <dl>
              <div><dt>الإيرادات</dt><dd>{numberLabel(board.income)} ج.م</dd></div>
              <div><dt>المصروفات</dt><dd>{numberLabel(board.expense)} ج.م</dd></div>
              <div><dt>الصافي المسجّل</dt><dd>{numberLabel(board.income - board.expense)} ج.م</dd></div>
            </dl>
            <Link className="office-link" to="/office?view=money">الأتعاب والخزينة ←</Link>
          </section>
          <History revision={revision}/>
        </aside>
      </div>}
    {seed && <TaskDialog seed={seed} onClose={() => create(undefined)} onSaved={() => { create(undefined); refresh(); }}/>}
  </>;
}

const views = [
  ['day','يوم المكتب'], ['money','الأتعاب والخزينة'], ['originals','أصول المستندات'],
  ['contacts','التواصل والطلبات'], ['reports','التقارير'],
] as const;

export default function OfficeBoardPage() {
  usePageTitle('متابعة المكتب');
  const [params] = useSearchParams();
  const collecting = params.get('view') === 'collections';
  const current = collecting ? 'money' : views.find(([key]) => key === params.get('view'))?.[0] || 'day';
  const [revision, refresh] = useReducer(n => n + 1, 0);
  const [seed, create] = useState<TaskSeed>();
  const { canWrite, retry } = useOfficeAccess();
  const record = params.get('record') || undefined;
  const focus = params.get('focus') || undefined;
  return <section className="ops-page office-reference-frame">
    <AccessNotice/>
    <OfficeHeader title="متابعة المكتب" trail={<OfficeHomeTrail page="إدارة العمل"/>}
      action={current === 'day' && <div className="ops-actions"><button className="office-link" onClick={() => { retry(); refresh(); }}><RefreshCw size={16} aria-hidden/>تحديث</button>
        {canWrite && <OfficeButton icon={Plus} onClick={() => create({})}>إضافة مهمة</OfficeButton>}</div>}/>
    <nav className="ops-sections" aria-label="أقسام المكتب">{views.map(([key,title]) =>
      <Link key={key} aria-current={current === key ? 'page' : undefined} to={key === 'day' ? '/office' : '/office?view=' + key}>{title}</Link>)}</nav>
    {current === 'day' ? <DayBoard revision={revision} refresh={refresh} seed={seed} create={create}/> :
      current === 'reports' ? <OfficeReport/> : <Register collections={collecting} key={params.toString()} readOnly={!canWrite} record={record} section={current} focus={focus}/>}
  </section>;
}
