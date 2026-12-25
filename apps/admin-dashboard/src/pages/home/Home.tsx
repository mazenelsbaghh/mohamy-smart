import SalesReport from '../analytics/SalesReport';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { ArrowLeft, Check, ChevronLeft, RefreshCw, Undo2, X } from 'lucide-react';
import { OfficeButton, OfficeHeading, OfficeSearch, OfficeTabs } from '@mohamy/shared-ui/office';
import { getOverview, groupByLawyer, reasons, setFollowUp, stamp, type FollowUp, type Overview, type Reason } from './overview';
import Trends from './Trends';
import './Home.css';

const categories = ['all', ...Object.keys(reasons)] as ('all' | Reason)[];
const matches = (item: FollowUp, filter: 'all' | Reason) => filter === 'all' || item.reason === filter;

export default function Home() {
  const [data, setData] = useState<Overview>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | Reason>('all');
  const [done, setDone] = useState(false);
  const [selected, setSelected] = useState('');
  const [limit, setLimit] = useState(5);
  const sheet = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getOverview(controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError('تعذّر تحميل آخر بيانات المتابعة.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)');
    const close = () => { if (desktop.matches) sheet.current?.close(); };
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);

  const search = query.trim().toLowerCase();
  const pool = (data?.followUps ?? []).filter(item => (item.history[0]?.done ?? false) === done &&
    [item.name, item.detail, reasons[item.reason].why].some(value => value.toLowerCase().includes(search)));
  const groups = groupByLawyer(pool.filter(item => matches(item, category)));
  const visible = groups.slice(0, limit);
  const active = visible.find(group => group[0].userId === selected) ?? visible[0];

  function reset() {
    setSelected('');
    setLimit(5);
    setFeedback('');
  }

  async function change(item: FollowUp) {
    if (saving || loading) return;
    setSaving(true);
    setFeedback('');
    try {
      await setFollowUp(item, !done);
      setFeedback((done ? 'أُعيدت المتابعة · ' : 'تم تسجيل المتابعة · ') + item.name);
      setRefresh(n => n + 1);
    } catch (failure) {
      if (isAxiosError(failure) && failure.response?.status === 409) {
        setFeedback('تغيّرت الحالة بالفعل. حدّثنا القائمة.');
        setRefresh(n => n + 1);
      } else setFeedback('تعذّر تسجيل المتابعة. راجع الاتصال وحاول مجددًا.');
    } finally {
      setSaving(false);
      sheet.current?.close();
    }
  }

  const details = active && <>
    <h2>{active[0].name}</h2>
    <Link className="admin-link" to={'/lawyers/' + active[0].userId}>فتح ملف المحامي <ArrowLeft size={17} /></Link>
    {active.map((item, index) => {
      const reason = reasons[item.reason];
      return <details key={item.sourceId + item.reason + index} className="reason" open={index === 0}>
        <summary>{reason.why}</summary>
        <p><bdi>{item.detail}</bdi></p>
        <small>{reason.date} · {stamp(item.at)}</small>
        <div className="next-step"><strong>الخطوة المقترحة</strong><p>{reason.action}</p></div>
        {item.history.length > 0 && <details>
          <summary>سجل المتابعة</summary>
          {item.history.map(entry => <p key={entry.changedAt}>{entry.admin} · {entry.done ? 'تمّت المتابعة' : 'إعادة فتح'} · {stamp(entry.changedAt)}</p>)}
        </details>}
        <OfficeButton icon={done ? Undo2 : Check} disabled={loading || saving || Boolean(error)} onClick={() => change(item)}>
          {done ? 'إعادة للمتابعة' : 'تمّت المتابعة'}
        </OfficeButton>
      </details>;
    })}
    <small>تسجيل المتابعة لا يغيّر الدفع أو الاشتراك ولا يرسل رسالة.</small>
  </>;

  return (
    <section className="admin-office">
      <OfficeHeading title="مين محتاج متابعة النهارده؟" trail={
        <button className="admin-link" type="button" onClick={() => setRefresh(n => n + 1)} disabled={loading || saving}>
          <RefreshCw size={15} /> {data ? 'آخر تحديث · ' + stamp(data.asOf) : 'متابعة اليوم'}
        </button>
      } action={<OfficeSearch label="ابحث في حالات اليوم" value={query} onChange={value => { reset(); setQuery(value); }} />} />
      <SalesReport compact revision={refresh}/>
      {error && <p role="alert">{error} <OfficeButton secondary onClick={() => setRefresh(n => n + 1)}>إعادة المحاولة</OfficeButton></p>}
      {loading && !data && <OfficePlaceholder variant="table" label="جارٍ تحميل المتابعات والتحليلات…" />}
      {data && <>
        <div className="queue-head">
          <h2>المحامون حسب الأولوية</h2>
          <OfficeTabs labels={['مفتوحة', 'تمّت متابعتها']} active={Number(done)}
            onChange={i => { reset(); setDone(Boolean(i)); setCategory('all'); setQuery(''); }} />
        </div>
        <div className="queue-counts" role="group" aria-label="تصفية حسب السبب">
          {categories.map(key => <button key={key} type="button" aria-pressed={key === category}
            onClick={() => { reset(); setCategory(key); }}>
            <b>{groupByLawyer(pool.filter(item => matches(item, key))).length}</b>
            {key === 'all' ? 'كل المتابعات' : reasons[key].label}
          </button>)}
        </div>
        <div role="status" className="queue-status">{feedback || (loading ? 'جارٍ التحديث…' : '')}</div>
        {active ? <div className="queue-grid">
          <section className="admin-panel queue-list">
            {visible.map(group => {
              const item = group[0];
              return <button type="button" key={item.userId} aria-pressed={active === group} onClick={() => {
                setSelected(item.userId);
                if (window.matchMedia('(max-width: 900px)').matches) sheet.current?.showModal();
              }}>
                <strong>{item.name}</strong>
                <span>{reasons[item.reason].why}{group.length > 1 && <> · <bdi dir="ltr">+{group.length - 1}</bdi></>}</span>
                <small>{stamp(item.at)}</small><ChevronLeft aria-hidden size={18} />
              </button>;
            })}
            <div className="queue-foot"><small>عرض {visible.length} من {groups.length} · قد يظهر المحامي تحت أكثر من سبب</small>
              {limit < groups.length && <button className="admin-link" onClick={() => setLimit(limit + 10)}>عرض المزيد</button>}
            </div>
          </section>
          <aside className="admin-panel queue-detail">{details}</aside>
          <dialog ref={sheet} className="admin-panel queue-sheet" aria-label="تفاصيل المتابعة">
            <button type="button" aria-label="إغلاق التفاصيل" onClick={() => sheet.current?.close()}><X /></button>
            {details}
          </dialog>
        </div> : <p className="admin-panel empty">{query ? 'لا توجد نتائج مطابقة.' : done ? 'لا توجد متابعات مسجّلة في هذه المجموعة.' : 'لا توجد حالات مفتوحة في هذه المجموعة.'}</p>}
        <Trends days={data.days} />
      </>}
    </section>
  );
}
