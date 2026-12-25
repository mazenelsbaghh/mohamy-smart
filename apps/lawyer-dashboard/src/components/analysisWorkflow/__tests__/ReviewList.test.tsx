import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReviewList from '../ReviewList';

const entries = ['خطاب استلام', 'تقرير', 'عقد', 'محضر', 'فاتورة', 'إذن صَرْف رقم ١٩', 'خطاب ثانٍ'];

function Example({ items = entries }: { items?: string[] }) {
  const [excluded, setExcluded] = useState<string[]>([]);
  return (
    <ReviewList items={items} column="الوقائع" selectedLabel="المختارة" excludedLabel="المستبعدة"
      searchLabel="ابحث في الوقائع" searchText={item => item} isSelected={item => !excluded.includes(item)}>
      {(item, index) => (
        <button key={item} type="button" aria-pressed={!excluded.includes(item)} onClick={() => setExcluded(old =>
          old.includes(item) ? old.filter(x => x !== item) : [...old, item]
        )}>
          {index + 1} {item}
        </button>
      )}
    </ReviewList>
  );
}

describe('reviewing long case lists', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('matches Arabic spellings and digits without renumbering or modifying the original text', () => {
    render(<Example />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'اذن صرف رقم 19' } });
    expect(screen.getByRole('button', { name: '6 إذن صَرْف رقم ١٩' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('1 خطاب استلام')).not.toBeInTheDocument();
    expect(screen.getByText(/خارج النتائج/)).toHaveTextContent('٦');
  });

  it('keeps changes made in filtered results, including after recovery from an empty search', () => {
    render(<Example />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'خطاب' } });
    fireEvent.click(screen.getByText('7 خطاب ثانٍ'));
    fireEvent.click(screen.getByRole('button', { name: /المستبعدة/ }));
    expect(screen.queryByText('1 خطاب استلام')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'المعاينة' } });
    fireEvent.click(screen.getByText('عرض الكل'));
    expect(screen.getByText('7 خطاب ثانٍ')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('1 خطاب استلام')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('3 عقد')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('keeps the short list free of search and filter controls', () => {
    render(<Example items={entries.slice(0, 5)} />);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByText('5 فاتورة')).toBeVisible();
  });
});
