import { stageStatus, type StageProgress } from './stageGuide';
import { useId } from 'react';
import type { StepMeta } from './workflowConstants';
import './WorkflowStagePicker.css';

type WorkflowStagePickerProps = {
  flow?: StageProgress;
  steps: readonly StepMeta[];
  active: number;
  canSelect: (index: number) => boolean;
  onSelect: (index: number) => void;
};

export default function WorkflowStagePicker({ flow, steps, active, canSelect, onSelect }: WorkflowStagePickerProps) {
  const progressId = useId();
  const position = steps.findIndex(step => step.id - 1 === active) + 1;

  return (
    <div className="office-stage-picker">
      <span id={progressId}>
        المرحلة {position.toLocaleString('ar-EG')} من {steps.length.toLocaleString('ar-EG')}
      </span>
      <div className="office-stage-track" aria-hidden>
        {steps.map((step, index) => (
          <span key={step.id} data-position={index + 1 === position ? 'current' : index < position ? 'past' : 'next'} />
        ))}
      </div>
      <select
        aria-label="كل المراحل"
        aria-describedby={progressId}
        value={active}
        onChange={event => onSelect(Number(event.currentTarget.value))}
      >
        {steps.map(step => {
          const index = step.id - 1;
          const locked = index !== active && !canSelect(index);
          const text = flow && stageStatus(flow,index,steps[2]?.label === 'الدفوع').text;
          return (
            <option key={step.id} value={index} disabled={locked}>
              {step.label}{locked ? ' · غير متاحة بعد' : text ? ' · ' + text : ''}
            </option>
          );
        })}
      </select>
    </div>
  );
}
