import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OfficeButton } from '@mohamy/shared-ui/office';
import api from '../../../APIs/api';

type Metric = {
  key: string;
  label: string;
  amount: number;
  definition: string;
};
type People = {
  items: { userId: string; name: string; value: number }[];
  total: number;
  page: number;
  sum: number;
};
type Unit = 'money' | 'people' | 'activity';
const fmt = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });

function PeopleList({ metric, unit }: { metric: Metric; unit: Unit }) {
  const [result, setResult] = useState<People>();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    setFailed(false);
    api.get<{ data: People }>('/analytics/people', {
      signal: controller.signal, params: { metric: metric.key, page },
    }).then(({ data }) => {
      if (!Array.isArray(data.data?.items)) throw new Error('Incomplete report');
      if (!controller.signal.aborted) setResult(data.data);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [metric.key, page, attempt]);

  return <div className="report-details" aria-live="polite">
    <h3>{metric.label}</h3><p>{metric.definition}</p>
    {failed ? <OfficeButton secondary onClick={() => setAttempt(n => n + 1)}>إعادة تحميل التفاصيل</OfficeButton>
      : !result ? <OfficePlaceholder label="جارٍ تحميل الأسماء…" /> : <>
        {(unit === 'money' ? result.sum : result.total) !== metric.amount &&
          <p role="status">تغيّرت البيانات منذ تحميل التقرير. حدّث الصفحة لمراجعة الإجمالي.</p>}
        {result.total === 0 && <p>لا توجد أسماء مطابقة.</p>}
        {result.items.map(person => (
          <Link key={person.userId} to={'/lawyers/' + person.userId}>
            <strong>{person.name}</strong>
            {unit === 'people' ? 'فتح الملف' : fmt(person.value) + (unit === 'money' ? ' ج.م' : ' عملية')}
          </Link>
        ))}
        {result.total > 20 && <div className="queue-head">
          <OfficeButton secondary disabled={page === 1} onClick={() => setPage(page - 1)}>السابق</OfficeButton>
          <span>{page} من {Math.ceil(result.total / 20)}</span>
          <OfficeButton secondary disabled={page * 20 >= result.total} onClick={() => setPage(page + 1)}>التالي</OfficeButton>
        </div>}
      </>}
  </div>;
}

export default function MetricGroup({ metrics, unit }: { metrics: Metric[]; unit: Unit }) {
  const [key, setKey] = useState('');
  const selected = metrics.find(metric => metric.key === key);
  return <div className="admin-panel">
    <div className="report-metrics">
      {metrics.map(metric => <button type="button" key={metric.key} aria-expanded={selected?.key === metric.key}
        disabled={metric.amount == null} onClick={() => setKey(key === metric.key ? '' : metric.key)}>
        <span>{metric.label}</span>
        <strong>{metric.amount == null ? '—' : fmt(metric.amount) + (unit === 'money' ? ' ج.م' : '')}</strong>
      </button>)}
    </div>
    {selected && <PeopleList key={selected.key} metric={selected} unit={unit} />}
  </div>;
}
