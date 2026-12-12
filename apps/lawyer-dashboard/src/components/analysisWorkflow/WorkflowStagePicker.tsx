import { useId } from 'react';
import type { StepMeta } from './workflowConstants';
import './WorkflowStagePicker.css';

type WorkflowStagePickerProps = {
  steps: readonly StepMeta[];
  active: number;
  canSelect: (index: number) => boolean;
  onSelect: (index: number) => void;
};

export default function WorkflowStagePicker({ steps, active, canSelect, onSelect }: WorkflowStagePickerProps) {
  const progressId = useId();
  const position = steps.findIndex(step => step.id - 1 === active) + 1;

  return (
    <div className="office-stage-picker">
      <span id={progressId}>
        المرحلة {position.toLocaleString('ar-EG')} من {steps.length.toLocaleString('ar-EG')}
      </span>
      <select
        aria-label="كل المراحل"
        aria-describedby={progressId}
        value={active}
        onChange={event => onSelect(Number(event.currentTarget.value))}
      >
        {steps.map(step => {
          const index = step.id - 1;
          return <option key={step.id} value={index} disabled={index !== active && !canSelect(index)}>{step.label}</option>;
        })}
      </select>
    </div>
  );
}
