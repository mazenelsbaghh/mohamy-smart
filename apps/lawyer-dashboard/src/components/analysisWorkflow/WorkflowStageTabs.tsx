import type { useServerWorkflow } from '../../hooks/useServerWorkflow';
import { CitedSources } from './CitedSources';
import { ReviewContext } from './reviewState';
import { OfficeButton } from '../office/OfficeUI';
import ReadingTools from '../office/ReadingTools';
import { useAppSelector } from '../../hooks/reduxHooks';
import { stageHint, stageStatus, type StageProgress } from './stageGuide';
import usePageTitle from '../../hooks/usePageTitle';
import { LockKeyhole } from 'lucide-react';
import { Tab, Tabs } from '@heroui/react';
import type { ReactNode, Ref } from 'react';
import { WORKFLOW_TAB_PROPS, type StepMeta } from './workflowConstants';
import './WorkflowStagePicker.css';

const numberedTabClassNames = {
  base: 'office-numbered-step-tabs',
  tabList: 'office-numbered-step-list',
  panel: 'office-numbered-step-panel',
};

type WorkflowStageTabsProps = {
  server?: ReturnType<typeof useServerWorkflow>;
  label: string;
  flow: StageProgress;
  steps: readonly StepMeta[];
  active: number;
  content: readonly ReactNode[];
  contentRef: Ref<HTMLDivElement>;
  canSelect: (index: number) => boolean;
  onSelect: (index: number) => void;
};

// The defence memo keeps the analysis of its defences apart from their list, so its stages read other steps.
const citing = (flow: StageProgress, index: number, defense: boolean) => {
  const outputs = (flow.outputs ?? {}) as Record<number, unknown>;
  return (defense ? [[], [1], [2, 3], [4], [5]][index] ?? [] : index ? [index] : []).map(step => outputs[step] ?? null);
};

export default function WorkflowStageTabs({ server, flow, label, steps, active, content, contentRef, canSelect, onSelect }: WorkflowStageTabsProps) {
  const owner = useAppSelector(state => state.auth?.user?.userId);
  const defense = label.includes('مذكرة الدفاع');
  const key = owner && flow.runId != null ? 'reading:' + owner + ':' + location.pathname + ':' + flow.runId + ':' + active : undefined;
  usePageTitle((steps.find(step => step.id - 1 === active)?.label ?? '') + ' · ' + label.replace(/^مراحل /, ''));
  return (
    <Tabs aria-label={label} selectedKey={String(active)} onSelectionChange={key => onSelect(Number(key))}
      classNames={numberedTabClassNames} {...WORKFLOW_TAB_PROPS}>
      {steps.map((step, position) => {
        const index = step.id - 1;
        const previous = steps[position - 1];
        const locked = active !== index && !canSelect(index);
        const { conflict, text } = stageStatus(flow, index, defense);
        const title = (
          <>
            <span className="office-numbered-step-number" aria-hidden>
              {locked ? <LockKeyhole size={15} /> : (position + 1).toLocaleString('ar-EG')}
            </span>
            <span>{step.label}
              {text && (!locked || conflict) && <small className="stage-state" data-warning={!!conflict}>{text}</small>}
            </span>
          </>
        );

        return (
          <Tab key={String(index)} title={title} isDisabled={locked}>
            <div ref={contentRef} className="office-workflow-stage-content" role="group" aria-label={step.label} tabIndex={-1}>
              <div className="stage-direction">
                <strong>المرحلة {(position + 1).toLocaleString('ar-EG')} من {steps.length.toLocaleString('ar-EG')} · {step.label}</strong>
                {server?.selectionSync && <span role="status" className="stage-selection-save">
                  {server.selectionSync === 'saved' ? 'اختياراتك محفوظة' : server.selectionSync === 'pending'
                    ? 'جارٍ حفظ الاختيارات' : server.selectionSync === 'volatile' ? 'تعذّر الحفظ على الجهاز. أبقِ الصفحة مفتوحة.'
                    : 'اختياراتك على الجهاز. سنعيد الحفظ عند الاتصال.'}
                  {['failed','volatile'].includes(server.selectionSync) &&
                    <button type="button" className="office-link" onClick={server.retrySelection}>إعادة الحفظ</button>}
                </span>}
                {previous && canSelect(previous.id - 1) &&
                  <button className="office-link" type="button" onClick={() => onSelect(previous.id - 1)}>السابق · {previous.label}</button>}
              </div>
              {server?.error && <p role="alert" className="stage-warning">تعذّر تحديث حالة المسار. <button type="button" className="office-link" onClick={server.refresh}>إعادة المحاولة</button></p>}
              <ReadingTools key={key ?? index} storageKey={key} target=".stage-body" description={stageHint(flow,step.label)}
                cost={flow.isReadOnly || !index ? undefined : position === steps.length - 1
                  ? 'التنزيل دون خصم نقاط.'
                  : defense && index === 2 ? 'تحليل كل دفع أو إعادة تحليله بنقطة عند النجاح.' : 'كل خطوة توليد ناجحة بنقطة، بما فيها إعادة التوليد.'}/>
              {conflict && <p role="alert" className="stage-warning">{conflict.message}</p>}
              <ReviewContext.Provider value={server ?? null}>
                {server?.run?.state === 'Review' && !server.run.report && position === steps.length - 1 && (
                  <div className="stage-warning" role="alert">
                    {server.run.message} <OfficeButton disabled={server.busy} onClick={() => void server.submit()}>متابعة بعد التصحيح</OfficeButton>
                  </div>
                )}
                <div className="stage-body">{content[index]}</div>
              </ReviewContext.Provider>
              {content[index] && <CitedSources output={citing(flow, index, defense)} name={'cited-' + index} />}
            </div>
          </Tab>
        );
      })}
    </Tabs>
  );
}
