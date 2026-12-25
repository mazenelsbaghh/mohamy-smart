import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { normalizeCaseSearchText } from '../../pages/cases/caseSearch';
import { OfficeSearch } from '../office/OfficeUI';
import './ReviewList.css';

export const reviewSearchThreshold = 6;

export function ReviewColumns({ title, count, end, inclusion = 'إدراج' }: {
  title: string;
  count: number;
  end: RefObject<HTMLElement | null>;
  inclusion?: string;
}) {
  return (
    <div className="review-columns">
      <span role="status">{title} · {count.toLocaleString('ar-EG')}</span>
      {count >= reviewSearchThreshold && <button type="button" className="review-jump" onClick={() => {
        end.current?.focus({ preventScroll: true });
        end.current?.scrollIntoView({ block: 'start' });
      }}>نهاية القائمة <ArrowDown size={15} aria-hidden /></button>}
      <span>{inclusion}</span>
    </div>
  );
}

type Props<T> = {
  items: readonly T[];
  searchLabel: string;
  column: string;
  selectedLabel: string;
  excludedLabel: string;
  isSelected: (item: T) => boolean;
  searchText: (item: T, index: number) => string;
  children: (item: T, index: number) => ReactNode;
};

export default function ReviewList<T>({
  items, searchLabel, column, selectedLabel, excludedLabel, isSelected, searchText, children,
}: Props<T>) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const toolbar = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLButtonElement>(null);
  const searchable = items.length >= reviewSearchThreshold;
  const term = searchable ? normalizeCaseSearchText(query) : '';
  const rows = items.map((item, index) => ({ item, index, selected: isSelected(item) }));
  const matches = term ? rows.filter(row => normalizeCaseSearchText(searchText(row.item, row.index)).includes(term)) : rows;
  const selected = matches.filter(row => row.selected).length;
  const results = !searchable || filter === 'all' ? matches : matches.filter(row => row.selected === (filter === 'selected'));
  const hiddenSelected = rows.filter(row => row.selected).length - results.filter(row => row.selected).length;
  const reset = () => {
    setQuery('');
    setFilter('all');
    toolbar.current?.querySelector('input')?.focus();
  };

  return (
    <div className="review-list">
      {searchable && <div className="review-tools" ref={toolbar}>
        <OfficeSearch value={query} onChange={setQuery} label={searchLabel} />
        <div role="group" className="review-filters" aria-label="تصفية حسب الاختيار">
          {([
            ['all', 'الكل', matches.length],
            ['selected', selectedLabel, selected],
            ['excluded', excludedLabel, matches.length - selected],
          ] as const).map(([value, label, count]) => (
            <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
              {label} <span>{count.toLocaleString('ar-EG')}</span>
            </button>
          ))}
        </div>
      </div>}
      <ReviewColumns title={column} count={results.length} end={end} />
      {results.map(({ item, index }) => children(item, index))}
      {!results.length && <div className="review-empty">
        <p role="status">{term ? 'لا توجد نتائج مطابقة للبحث والتصفية.' : 'لا توجد عناصر بهذا الاختيار.'}</p>
        <button className="office-link" type="button" onClick={reset}>عرض الكل</button>
      </div>}
      {hiddenSelected > 0 && <p className="review-hidden-count" role="status">
        المختارة خارج النتائج · {hiddenSelected.toLocaleString('ar-EG')}
      </p>}
      {results.length >= reviewSearchThreshold && <button ref={end} type="button" className="review-jump"
        onClick={() => toolbar.current?.querySelector('input')?.focus()}>
        العودة للبحث <ArrowUp size={15} aria-hidden />
      </button>}
    </div>
  );
}
