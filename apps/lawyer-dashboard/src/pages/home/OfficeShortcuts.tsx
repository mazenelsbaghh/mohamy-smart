import { Link } from 'react-router-dom';
import { useOfficePreferences } from '../../hooks/useOfficePreferences';
import { OfficePin } from '../../components/office/OfficePin';
import { quickActions } from '../../components/office/quickActions';
import { recentWorkflows, resumePath } from '../../hooks/recentWorkflow';
import { getWorkflowCatalogItem } from '../cases/subPagesCases/analysis/workflowCatalog';
import type { TCase } from '../../redux/cases/casesSlice';
import { useAppSelector } from '../../hooks/reduxHooks';
import { format } from 'date-fns';

export function OfficeShortcuts({ cases }: { cases: TCase[] }) {
  const userId = useAppSelector(state => state.auth.user?.userId);
  const { saved } = useOfficePreferences('cases');
  const byId = new Map(cases.map(c => [String(c.id), c]));
  const drafts = recentWorkflows(userId).filter(d => byId.get(d.caseId)?.isActive !== false);
  const papers = useOfficePreferences('paperFollowUp').saved;
  const powers = useOfficePreferences('poaEnd').saved;
  const today = format(new Date(), 'yyyy-MM-dd');
  const due = [...papers].filter(([, date]) => date <= today);
  const expired = [...powers].filter(([, date]) => date <= today);

  return <div className="office-shortcuts">
    <nav aria-label="إجراءات سريعة">
      {quickActions.map(action => <Link key={action.url} to={action.url}><action.icon size={19} aria-hidden/>{action.name}</Link>)}
    </nav>
    {Boolean(due.length || expired.length) && <div className="office-reminders" role="status">
      {due.length > 0 && <Link to="/process-server-papers">حان موعد متابعة أوراق المحضرين ({due.length.toLocaleString('ar-EG')})</Link>}
      {expired.length > 0 && <Link to="/legal-library/power-of-attorneys">راجع تواريخ انتهاء التوكيلات ({expired.length.toLocaleString('ar-EG')})</Link>}
    </div>}
    {saved.size > 0 && <div><b>القضايا المثبّتة</b>
      {[...saved].map(([id, number]) => <span key={id}>
        <Link to={'/cases/' + encodeURIComponent(id)}>{byId.get(id)?.title || (id === number ? 'قضية مثبّتة' : 'ملف ' + number)}</Link>
        <OfficePin group="cases" id={id} label={number}/>
      </span>)}
    </div>}
    {drafts.length > 1 && <details>
      <summary>آخر الأعمال على الجهاز ({drafts.length.toLocaleString('ar-EG')})</summary>
      {drafts.map(draft => <Link key={draft.caseId} to={resumePath(draft)}>
        {draft.caseName} · {getWorkflowCatalogItem(draft.route)?.selectionTitle} · {draft.stepName} ←
      </Link>)}
    </details>}
  </div>;
}
