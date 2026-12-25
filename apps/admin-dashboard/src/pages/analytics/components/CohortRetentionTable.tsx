import type { CohortDataDto } from '../../../features/analytics/analyticsService';

function conversion(count: number | null | undefined, total: number) {
  return count == null || !total ? '—' : count + ' (' + Math.round(100 * count / total) + '٪)';
}

export default function CohortRetentionTable({ data }: { data: CohortDataDto[] }) {
  if (!data.length) return <p>لا توجد تسجيلات خلال الأشهر الستة المكتملة.</p>;
  return <div className="admin-panel cohorts">
    {data.map(row => (
      <details key={row.cohortMonth}>
        <summary><bdi>{row.cohortMonth}</bdi> · عدد المسجلين {row.totalUsers} · دفعوا خلال 30 يومًا {conversion(row.firstPayments, row.totalUsers)}</summary>
        <dl>
          <div><dt>أول قضية خلال 30 يومًا</dt><dd>{conversion(row.firstCases, row.totalUsers)}</dd></div>
          <div><dt>أول دفعة خلال 30 يومًا</dt><dd>{conversion(row.firstPayments, row.totalUsers)}</dd></div>
          {[1, 2, 3].map(i => {
            const value = row.retentionRates['الشهر ' + i];
            return <div key={i}><dt>نشاط الشهر {i} بعد التسجيل</dt><dd>{value == null ? '—' : value + '٪'}</dd></div>;
          })}
        </dl>
      </details>
    ))}
  </div>;
}
