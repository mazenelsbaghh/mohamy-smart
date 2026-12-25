import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { watching, type WorkflowExecution } from '../../hooks/useServerWorkflow';
import { AutoRunProgressOverlay } from './AutoRunProgressOverlay';
import type { Server } from './reviewState';

const steps = ['الوقائع', 'الطلبات', 'الصياغة النهائية'].map(label => ({ label }));
const findings = [{ question: 'هل قُدّم الطلب؟', quote: 'طلب تعويض', reason: 'لم يُذكر في الوقائع' }];

describe('automatic review during generation', () => {
  it('keeps answers across polling, requires a correction and continues to assembly', () => {
    const submit = vi.fn();
    const run = { id: 'one', state: 'Review', step: 98, report: { findings }, points: 2 } as WorkflowExecution;
    const view = (row: WorkflowExecution) =>
      <AutoRunProgressOverlay steps={steps} server={{ run: row, submit } as unknown as Server} />;
    expect(watching(run)).toBe(true);
    expect(watching({ ...run, report: undefined })).toBe(false);
    const page = render(view(run));
    const order = screen.getAllByRole('listitem');
    expect(order[2]).toHaveAttribute('aria-current', 'step');
    expect(order[2]).toHaveTextContent('مراجعة الوقائع والطلبات');
    expect(order[3]).toHaveTextContent('الصياغة النهائية');
    expect(order[3]).toHaveAttribute('data-status', 'pending');
    expect(screen.queryByText('استئناف')).toBeNull();
    const proceed = screen.getByRole('button', { name: 'اعتماد الإجابات ومتابعة الصياغة' });
    expect(proceed).toBeDisabled();
    fireEvent.click(screen.getByLabelText('اكتب التصحيح'));
    expect(proceed).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'طلب تسليم' } });
    page.rerender(view({ ...run, report: { findings: [{ ...findings[0] }] } }));
    expect(screen.getByRole('textbox')).toHaveValue('طلب تسليم');
    fireEvent.click(proceed);
    expect(submit).toHaveBeenCalledWith('decisions', [{ action: 'replace', value: 'طلب تسليم' }]);
    page.rerender(view({ ...run, state: 'Running', step: 2, report: undefined }));
    expect(screen.getAllByRole('listitem')[3]).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(watching({ ...run, state: 'Completed' })).toBe(false);
  });
});
