import type { WorkflowExecution } from '../../hooks/useServerWorkflow';

export function KnowledgeReview({ run }: { run?: WorkflowExecution | null }) {
  const evidence = run?.knowledge;
  if (!evidence || !['Review', 'Completed'].includes(run.state)) return null;
  const links = evidence.sources.filter(item => /^https:\/\//i.test(item.link));
  if (!links.length && !evidence.notes.length) return null;

  return <details dir="rtl" className="office-panel mb-3 p-4 break-words" open={evidence.notes.length > 0}>
    <summary className="font-bold cursor-pointer">مراجعة الأسانيد قبل التجميع</summary>
    {evidence.notes.length > 0 && <ul className="list-disc ps-5 my-2">
      {evidence.notes.map((note, index) => <li key={index}>{note}</li>)}
    </ul>}
    {links.length > 0 && <>
      <p className="my-2 text-sm">مراجع استرجعتها المراجعة. افحص انطباقها على الواقعة قبل الإيداع.</p>
      <ul className="space-y-2">
        {links.map(({ link, label }) => <li key={label}>
          <a className="underline underline-offset-4" href={link} target="_blank" rel="noopener noreferrer">{label}</a>
        </li>)}
      </ul>
    </>}
  </details>;
}
