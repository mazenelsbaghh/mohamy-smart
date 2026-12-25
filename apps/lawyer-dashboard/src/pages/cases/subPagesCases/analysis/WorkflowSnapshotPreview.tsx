import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useMatch } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { isAxiosError } from 'axios';
import api from '../../../../APIs/api';
import { OfficeButton, OfficeHeader, OfficeTabs } from '../../../../components/office/OfficeUI';
import WorkflowDraftReview from '../../../../components/analysisWorkflow/WorkflowDraftReview';
import { buildClaimDocument, buildDefenseMemoDocument } from '../../../../components/analysisWorkflow/workflowDraftDocuments';
import usePageTitle from '../../../../hooks/usePageTitle';
import {
  compactWorkflowOutputs,
  isWorkflowSnapshotFor,
  parseWorkflowSnapshotId,
  parseWorkflowSnapshotOutputs,
  snapshotDateFormat,
  type WorkflowSnapshotRecord,
} from '../../../../redux/shared/workflowSnapshotUtils';
import { getWorkflowCatalogItem, type WorkflowCatalogItem } from './workflowCatalog';
import WorkflowSnapshotContent from './WorkflowSnapshotContent';
import { getSnapshotDraft } from './workflowSnapshotFields';
import { caseHistoryDestination } from '../../caseFileNavigation';
import './WorkflowSnapshotPreview.css';

type SavedStage = { step: number; label: string; output: unknown };
type SnapshotView =
  | { status: 'loading' | 'unavailable' | 'failed' }
  | { status: 'ready'; record: WorkflowSnapshotRecord; stages: SavedStage[] };

// The defense workflow stores explanations as a separate output within the defenses screen.
const defenseStageNames: Record<number, string> = {
  3: 'شرح الدفوع',
  4: 'الطلبات',
  5: 'المذكرة النهائية',
};

function getSavedStages(record: WorkflowSnapshotRecord, catalog: WorkflowCatalogItem): SavedStage[] {
  return Object.entries(compactWorkflowOutputs(parseWorkflowSnapshotOutputs(record.outputsJson)))
    .filter(([key]) => /^[1-9]\d*$/.test(key))
    .map(([key, value]) => {
      const index = Number(key);
      const label = (catalog.id === 'defense-memo' ? defenseStageNames[index] : undefined)
        ?? catalog.stepLabels[index] ?? `المرحلة ${index.toLocaleString('ar-EG')}`;
      return { step: index, label, output: value };
    });
}

export default function WorkflowSnapshotPreview({ snapshotId }: { snapshotId: string }) {
  const { state } = useLocation();
  const params = useMatch('/cases/:caseId/document-selection/:route')?.params;
  const caseId = params?.caseId ?? '';
  const catalog = getWorkflowCatalogItem(params?.route ?? '');
  const historyLocation = caseHistoryDestination(caseId, state);
  const savedSnapshotId = parseWorkflowSnapshotId(snapshotId);
  const [view, setView] = useState<SnapshotView>({ status: 'loading' });
  const [selectedStage, setSelectedStage] = useState(0);
  const [loadAttempt, setLoadAttempt] = useState(0);
  usePageTitle('عرض نسخة محفوظة');

  useEffect(() => {
    if (!caseId || !catalog || savedSnapshotId === null) {
      setView({ status: 'unavailable' });
      return;
    }
    const request = new AbortController();
    api.get<{ data: WorkflowSnapshotRecord }>(`/WorkflowSnapshots/${savedSnapshotId}`, { signal: request.signal })
      .then(({ data: { data: record } }) => {
        if (request.signal.aborted) return;
        if (!isWorkflowSnapshotFor(record, { id: savedSnapshotId, caseId, workflowType: catalog.id })) {
          setView({ status: 'unavailable' });
          return;
        }
        const stages = getSavedStages(record, catalog);
        setSelectedStage(Math.max(0, stages.length - 1));
        setView({ status: 'ready', record, stages });
      })
      .catch(error => {
        if (request.signal.aborted) return;
        setView({ status: isAxiosError(error) && [403, 404].includes(error.response?.status ?? 0) ? 'unavailable' : 'failed' });
      });
    return () => request.abort();
  }, [caseId, catalog, savedSnapshotId, loadAttempt]);

  const stage = view.status === 'ready' ? view.stages[selectedStage] : undefined;
  const finalStep = catalog?.id === 'defense-memo' ? 5 : (catalog?.stepLabels.length ?? 0) - 1;
  const draft = catalog?.id !== 'ruling-analysis' && stage?.step === finalStep ? getSnapshotDraft(stage.output) : null;
  const draftHtml = draft?.html;
  const draftBuilder = useMemo(() => {
    if (catalog?.id === 'preparing-statement-of-claims') return buildClaimDocument;
    if (catalog?.id === 'defense-memo' && draftHtml) return () => buildDefenseMemoDocument(draftHtml);
    return undefined;
  }, [catalog?.id, draftHtml]);

  return (
    <section className="office-snapshot-preview" dir="rtl">
      <OfficeHeader title={catalog?.screenTitle ?? 'نسخة محفوظة'} trail="النسخ السابقة"
        action={<Link className="office-secondary" to={historyLocation.to}
          state={{ ...historyLocation.state, returnSnapshotId: savedSnapshotId }}>
          <ArrowRight size={18} aria-hidden="true" /> العودة للنسخ السابقة
        </Link>} />
      {view.status === 'loading' && <OfficePlaceholder variant="text" label="جارٍ تحميل النسخة المحفوظة…" />}
      {view.status === 'unavailable' && <div className="office-panel"><p role="alert">النسخة غير متاحة في ملف القضية ده.</p></div>}
      {view.status === 'failed' && (
        <div className="office-panel office-snapshot-read-error">
          <p role="alert">تعذّر تحميل النسخة المحفوظة.</p>
          <OfficeButton secondary onClick={() => { setView({ status: 'loading' }); setLoadAttempt(attempt => attempt + 1); }}>
            إعادة المحاولة
          </OfficeButton>
        </div>
      )}
      {view.status === 'ready' && (
        <>
          <div className="office-snapshot-preview-meta">
            <div>
              <h2>{view.record.label || 'نسخة محفوظة'}</h2>
              <p>محفوظة في {snapshotDateFormat.format(new Date(view.record.createdAt))}</p>
            </div>
            {!draft && <span className="office-status">عرض فقط</span>}
          </div>
          {view.stages.length > 1 && (
            <OfficeTabs labels={view.stages.map(item => item.label)} active={selectedStage} onChange={setSelectedStage} />
          )}
          {stage && draft && catalog ? (
            <>
              <WorkflowDraftReview key={stage.step} title={stage.label} html={draft.html}
                name={catalog.selectionTitle} caseId={caseId} buildDocument={draftBuilder} />
              {draft.otherDetails && (
                <section className="office-panel office-snapshot-details">
                  <h2>بيانات النسخة</h2>
                  <WorkflowSnapshotContent value={draft.otherDetails} />
                </section>
              )}
            </>
          ) : stage ? (
            <article className="office-panel office-snapshot-document">
              <h2>{stage.label}</h2>
              <WorkflowSnapshotContent value={stage.output} richText />
            </article>
          ) : (
            <div className="office-panel"><p>مفيش محتوى محفوظ في النسخة دي.</p></div>
          )}
        </>
      )}
    </section>
  );
}
