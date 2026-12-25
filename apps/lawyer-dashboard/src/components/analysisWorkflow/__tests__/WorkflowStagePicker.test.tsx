import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import WorkflowStagePicker from '../WorkflowStagePicker';

const steps = [
  { id: 1, label: 'مراجعة الوقائع', icon: null },
  { id: 4, label: 'موضوع الدعوى ووقائعها', icon: null },
  { id: 6, label: 'الأساس القانوني', icon: null },
];

describe('WorkflowStagePicker', () => {
  it('counts visible stages while preserving the workflow step identifier', () => {
    const onSelect = vi.fn();
    const { getByRole, getByText } = render(
      <WorkflowStagePicker steps={steps} active={3} canSelect={() => true} onSelect={onSelect} />,
    );
    const picker = getByRole('combobox', { name: 'كل المراحل' });
    expect(getByText('المرحلة ٢ من ٣')).toBeTruthy();
    fireEvent.change(picker, { target: { value: '5' } });
    expect(onSelect).toHaveBeenCalledWith(5);
  });

  it('keeps the current stage visible and identifies unavailable destinations', () => {
    const { getByRole } = render(
      <WorkflowStagePicker steps={steps} active={0} canSelect={() => false} onSelect={vi.fn()} />,
    );
    expect(getByRole('option', { name: 'مراجعة الوقائع' })).toHaveProperty('disabled', false);
    expect(getByRole('option', { name: /الأساس القانوني · غير متاحة بعد/ })).toHaveProperty('disabled', true);
  });
});
