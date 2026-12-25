import { Link } from 'react-router-dom';
import { useOfficeData } from '../../hooks/useOfficeData';
import { cairoDay, dateLabel, type Task } from './officeQueue';
import TaskActions from './TaskActions';

export default function CaseTasks({ caseId, revision, refresh }: { caseId: string; revision: number; refresh: () => void }) {
  const response = useOfficeData<Task[]>('cases/' + caseId + '/tasks', revision);
  if (!response || response.data?.length === 0) return null;
  if (!response.data) return <p role="alert">تعذّر تحميل مهام القضية. <button className="office-link" onClick={refresh}>إعادة المحاولة</button></p>;
  const today = cairoDay(new Date());
  return <section className="office-panel office-case-facts">
    <div className="office-panel-head"><h2>مهام القضية</h2><Link className="office-link" to="/office">متابعة المكتب</Link></div>
    {response.data.map(t => {
      const day = t.date.slice(0, 10);
      return <article className="ops-row" key={t.id}>
        <div>
          <div className="ops-meta">{day < today && <strong className="ops-warning">متأخرة · </strong>}{dateLabel(day)} {t.time?.slice(0, 5)}</div>
          <h3>{t.title}</h3>
          {t.notes && <p>{t.notes}</p>}
        </div>
        <TaskActions task={t} refresh={refresh}/>
      </article>;
    })}
  </section>;
}
