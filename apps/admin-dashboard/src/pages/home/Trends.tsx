import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { OfficeTabs } from '@mohamy/shared-ui/office';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Day } from './overview';

const metrics = [
  { key: 'collected', title: 'التحصيل بالجنيه', definition: 'إجمالي الدفعات بالجنيه المصري وحالتها الحالية ناجحة، حسب يوم إنشاء طلب الدفع. الاستردادات منفصلة.' },
  { key: 'firstCases', title: 'أضافوا أول قضية', definition: 'عدد المحامين الذين أنشؤوا أول قضية مسجّلة لهم خلال الفترة. يُحسب المحامي مرة واحدة.' },
  { key: 'firstPayments', title: 'دفعوا لأول مرة', definition: 'المحامون حسب تاريخ أول عملية دفع ناجحة بمبلغ أكبر من صفر، دون اشتراكات التجربة.' },
  { key: 'reviewPayments', title: 'دفعات ما زالت قيد المراجعة', definition: 'طلبات الدفع التي أُنشئت خلال الفترة وما زالت تحتاج مراجعة. يتغيّر الرقم عند حلّ الحالات.' },
] as const;
const date = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const label = (value: string) => date.format(new Date(value));
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

export default function Trends({ days }: { days: Day[] }) {
  const [period, setPeriod] = useState(0);
  const [selected, setSelected] = useState(0);
  const count = period === 0 ? 7 : 30;
  const current = days.slice(-count);
  const prior = days.slice(-count * 2, -count);
  const metric = metrics[selected];
  const rows = current.map((day, i) => ({
    day: label(day.day), value: day[metric.key], previous: prior[i][metric.key], comparison: label(prior[i].day),
  }));
  const peak = rows.reduce((max, row) => row.value > max.value ? row : max);
  const totals = metrics.map(({ key }) => {
    const sum = (list: Day[]) => list.reduce((total, day) => total + Math.round(day[key] * 100), 0) / 100;
    const value = sum(current);
    const previous = sum(prior);
    const delta = value - previous;
    const change = previous === 0 ? (value ? 'لا توجد قيمة سابقة للمقارنة' : 'دون تغيير')
      : delta === 0 ? 'دون تغيير' : (delta > 0 ? 'زيادة ' : 'انخفاض ') + num(Math.abs(delta / previous * 100)) + '٪';
    return { value, previous, change, good: key === 'reviewPayments' ? delta < 0 : delta > 0 };
  });

  return <section className="admin-trends">
    <div className="queue-head">
      <div>
        <h2>إيه اللي اتغيّر؟</h2>
        <small>{rows[0].day} – {rows[count - 1].day} مقابل {rows[0].comparison} – {rows[count - 1].comparison} · أيام كاملة بتوقيت القاهرة</small>
      </div>
      <OfficeTabs labels={['آخر 7 أيام', 'آخر 30 يومًا']} active={period} onChange={setPeriod} />
    </div>
    <div className="admin-panel">
      <div className="trend-metrics">{metrics.map(({ key, title }, index) => {
        const total = totals[index];
        return <button type="button" key={key} aria-pressed={index === selected} onClick={() => setSelected(index)}>
          {title}<b>{num(total.value)}</b><small data-good={total.good}>{total.change}</small>
        </button>;
      })}</div>
      <div className="trend-body">
        <div>
          <div className="legend"><span>━ الفترة المحددة</span><span>┅ الفترة السابقة</span></div>
          <div dir="ltr" className="trend-chart" role="group" aria-label={metric.title}>
            <ResponsiveContainer width="100%" height={210}>
              <LineChart data={rows} margin={{ top: 8, right: 28, left: 0, bottom: 4 }}>
                <CartesianGrid vertical={false} stroke="var(--office-line)" />
                <XAxis dataKey="day" tick={{ fill: 'var(--office-muted)', fontSize: 13 }} minTickGap={28} />
                <YAxis width={60} tick={{ fill: 'var(--office-muted)', fontSize: 13 }} allowDecimals={false} />
                <Tooltip contentStyle={{ background: 'var(--office-surface)', direction: 'rtl' }}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.day + ' مقابل ' + payload?.[0]?.payload?.comparison} />
                <Line name="الفترة السابقة" dataKey="previous" stroke="var(--comparison)" strokeDasharray="5 4" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line name="الفترة المحددة" dataKey="value" stroke="var(--positive)" strokeWidth={3} dot={count === 7} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div aria-live="polite"><h3>{metric.title}</h3><p>{metric.definition}</p>
          <p>الفترة السابقة <b>{num(totals[selected].previous)}</b></p>
          {peak.value > 0 && <small>أعلى قيمة {num(peak.value)} يوم {peak.day}</small>}
        </div>
      </div>
      <details><summary>الأرقام يومًا بيوم</summary>
        <table><thead><tr><th>التاريخ</th><th>القيمة</th><th>المقابل</th><th>القيمة</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.day}><td>{row.day}</td><td>{num(row.value)}</td><td>{row.comparison}</td><td>{num(row.previous)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
    <Link className="admin-link" to="/analytics">تحليل الاشتراكات والاستخدام والاحتفاظ <ArrowLeft size={18} /></Link>
  </section>;
}
