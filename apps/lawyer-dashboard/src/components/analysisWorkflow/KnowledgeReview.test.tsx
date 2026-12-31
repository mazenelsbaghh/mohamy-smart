import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { WorkflowExecution } from '../../hooks/useServerWorkflow';
import { KnowledgeReview } from './KnowledgeReview';

describe('knowledge review', () => {
  const run = {
    state: 'Review',
    knowledge: {
      notes: ['تأكد من صفة المشتري'],
      sources: [
        { label: 'مرجع النشر', link: 'https://example.org/doc' },
        { label: 'رابط غير صالح', link: 'javascript:alert(1)' },
      ],
    },
  } as WorkflowExecution;

  it('keeps source notes separate from decisions and only exposes secure links', () => {
    render(<KnowledgeReview run={run} />);
    expect(screen.getByText('تأكد من صفة المشتري')).toBeVisible();
    expect(screen.getByRole('link')).toHaveAttribute('href', 'https://example.org/doc');
    expect(screen.queryByText('رابط غير صالح')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the wording of a source and says what kind of text it is', () => {
    render(<KnowledgeReview run={{ ...run, knowledge: { notes: ['راجع'], sources: [
      { label: 'القانون المدني، المادة 431', link: 'https://example.org/431', text: 'يلتزم البائع بتسليم المبيع', basis: 'نص المادة' },
      { label: 'حكم', link: '', text: 'مفاد منشور', basis: 'ملخص' },
    ] } } as WorkflowExecution} />);
    expect(screen.getByText('يلتزم البائع بتسليم المبيع')).toBeInTheDocument();
    expect(screen.getByText('ملخص')).toHaveAttribute('data-summary');
    expect(screen.getByText('فتح المصدر')).toHaveAttribute('href', 'https://example.org/431');
  });

  it('does not show previous research during regeneration', () => {
    const page = render(<KnowledgeReview run={{ ...run, state: 'Running' }} />);
    expect(page.container).toBeEmptyDOMElement();
    page.rerender(<KnowledgeReview run={{ ...run, state: 'Completed' }} />);
    expect(screen.getByText('مرجع النشر')).toBeVisible();
    page.rerender(<KnowledgeReview run={{ ...run, knowledge: null }} />);
    expect(page.container).toBeEmptyDOMElement();
  });
});
