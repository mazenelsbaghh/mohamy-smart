import { useOfficeAlerts } from '../office/useOfficeAlerts';
import { Link } from 'react-router-dom';
import { useOfficePreferences } from '../../hooks/useOfficePreferences';
import { OfficePin } from '../../components/office/OfficePin';
import { quickActions } from '../../components/office/quickActions';
import { recentWorkflows, resumePath } from '../../hooks/recentWorkflow';
import { getWorkflowCatalogItem } from '../cases/subPagesCases/analysis/workflowCatalog';
import type { TCase } from '../../redux/cases/casesSlice';
import { useAppSelector } from '../../hooks/reduxHooks';
import { cairoDay } from '../office/officeQueue';

export function OfficeShortcuts({ cases, officeOnly }: { cases: TCase[]; officeOnly?: boolean }) {
  const userId = useAppSelector(state => state.auth.user?.userId);
  const alerts = useOfficeAlerts();
  const dueCount = alerts?.count;
  const { saved } = useOfficePreferences('cases');
  const byId = new Map(cases.map(c => [String(c.id), c]));
  const drafts = recentWorkflows(userId).filter(d => byId.get(d.caseId)?.isActive !== false);
  const papers = useOfficePreferences('paperFollowUp').saved;
  const powers = useOfficePreferences('poaEnd').saved;
  const today = cairoDay(new Date());
  const due = [...papers].filter(([, date]) => date <= today);
  const expired = [...powers].filter(([, date]) => date <= today);

  return <div className="office-shortcuts">
    <nav aria-label="إجراءات سريعة">
      {quickActions.filter(a => !officeOnly || !['/documents','/legal-contracts/new'].includes(a.url)).map(action => <Link key={action.url} to={action.url}><action.icon size={19} aria-hidden/>{action.name}{action.url === '/office' && !!dueCount && <b aria-label="مستحق حتى اليوم">{dueCount.toLocaleString('ar-EG')}</b>}</Link>)}
    </nav>
    {!!alerts?.tomorrow && <div className="office-reminders"><Link to="/office?day=tomorrow">مواعيد بكرة · {alerts.tomorrow.toLocaleString('ar-EG')} ←</Link></div>}
    {Boolean(due.length || expired.length) && <div className="office-reminders" role="status">
      {due.length > 0 && <Link to="/process-server-papers">تذكيرات الجهاز · أوراق المحضرين ({due.length.toLocaleString('ar-EG')})</Link>}
      {expired.length > 0 && <Link to="/legal-library/power-of-attorneys">تذكيرات الجهاز · التوكيلات ({expired.length.toLocaleString('ar-EG')})</Link>}
    </div>}
    {saved.size > 0 && <div><b>القضايا المثبّتة</b>
      {[...saved].map(([id, number]) => <span key={id}>
        <Link to={'/cases/' + encodeURIComponent(id)}>{byId.get(id)?.title || (id === number ? 'قضية مثبّتة' : 'ملف ' + number)}</Link>
        <OfficePin group="cases" id={id} label={number}/>
      </span>)}
    </div>}
    {!officeOnly && drafts.length > 1 && <details>
      <summary>آخر الأعمال على الجهاز ({drafts.length.toLocaleString('ar-EG')})</summary>
      {drafts.map(draft => <Link key={draft.caseId} to={resumePath(draft)}>
        {draft.caseName} · {getWorkflowCatalogItem(draft.route)?.selectionTitle} · {draft.stepName} ←
      </Link>)}
    </details>}
  </div>;
}
