import { AnalysisStageListItem } from '../../../../../../components/analysisWorkflow/AnalysisStageLayout';
import type { AppealResultItem } from '../appealResults';

export default function AppealResultList({ items, emptyText }: { items: AppealResultItem[]; emptyText?: string }) {
  if (!items.length) return emptyText ? <p>{emptyText}</p> : null;

  return (
    <ol className="office-stage-list">
      {items.map(({ text, details }, index) => (
        <AnalysisStageListItem key={index} index={index + 1}>
          <strong className="text-[var(--office-text)]">{text}</strong>
          {details && <p>{details}</p>}
        </AnalysisStageListItem>
      ))}
    </ol>
  );
}
