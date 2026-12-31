import type { WorkflowExecution } from '../../hooks/useServerWorkflow';
import { SourceList } from '../office/SourceList';

export function KnowledgeReview({ run }: { run?: WorkflowExecution | null }) {
  const evidence = run?.knowledge;
  if (!evidence || !['Review', 'Completed'].includes(run.state)) return null;
  const sources = evidence.sources.map(item => ({ ...item, link: /^https:\/\//i.test(item.link) ? item.link : '' }))
    .filter(item => item.link || item.text);
  if (!sources.length && !evidence.notes.length) return null;

  return <details dir="rtl" className="office-panel mb-3 p-4 break-words" open={evidence.notes.length > 0}>
    <summary className="font-bold cursor-pointer">مراجعة الأسانيد قبل التجميع</summary>
    {evidence.notes.length > 0 && <ul className="list-disc ps-5 my-2">
      {evidence.notes.map((note, index) => <li key={index}>{note}</li>)}
    </ul>}
    {sources.length > 0 && <>
      <p className="my-2 text-sm">مراجع مقترحة. تأكد من انطباقها وقابل نصها بالأصل قبل الإيداع.</p>
      <SourceList sources={sources} name="workflow-source" />
    </>}
  </details>;
}
