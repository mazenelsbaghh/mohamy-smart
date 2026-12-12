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
  label: string;
  steps: readonly StepMeta[];
  active: number;
  content: readonly ReactNode[];
  contentRef: Ref<HTMLDivElement>;
  canSelect: (index: number) => boolean;
  onSelect: (index: number) => void;
};

export default function WorkflowStageTabs({ label, steps, active, content, contentRef, canSelect, onSelect }: WorkflowStageTabsProps) {


  return (
    <Tabs aria-label={label} selectedKey={String(active)} onSelectionChange={key => onSelect(Number(key))}
      classNames={numberedTabClassNames} {...WORKFLOW_TAB_PROPS}>
      {steps.map((step, position) => {
        const index = step.id - 1;
        const title = (
          <>
            <span className="office-numbered-step-number" aria-hidden>{(position + 1).toLocaleString('ar-EG')}</span>
            <span>{step.label}</span>
          </>
        );

        return (
          <Tab key={String(index)} title={title} isDisabled={active !== index && !canSelect(index)}>
            <div ref={contentRef} className="office-workflow-stage-content" role="group" aria-label={step.label} tabIndex={-1}>
              {content[index]}
            </div>
          </Tab>
        );
      })}
    </Tabs>
  );
}
