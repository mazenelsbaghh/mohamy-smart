import { Link } from 'react-router-dom';
import { useDebouncedSearch } from '../../hooks/useDebouncedSearch';
import { useOfficeData } from '../../hooks/useOfficeData';
import { hitPath, markedParts, type LibraryHit, type LibraryList } from '../../pages/legalLibrary/lawLibrary';

/** Laws and rulings under the office's own results. Empty where the library is not installed. */
export function LibraryHits({ query, close }: { query: string; close: () => void }) {
  const text = useDebouncedSearch(query);
  const found = useOfficeData<LibraryList<LibraryHit>>(text.length > 1 ? 'library?q=' + encodeURIComponent(text) : '', 0);
  if (!found || found.loading) return null;
  if (!found.data) return <section data-library><p>تعذّر البحث في القوانين والأحكام.</p></section>;
  return ([['law', 'القوانين'], ['ruling', 'الأحكام']] as const).map(([group, title]) => {
    const hits = found.data!.items.filter(hit => hit.group === group).slice(0, 4);
    return hits.length > 0 && <section key={group} data-library>
      <h2>{title}</h2>
      {hits.map(hit => <Link key={hitPath(hit)} to={hitPath(hit)} onClick={close}>
        <strong>{hit.item ? `المادة ${hit.item} · ${hit.title}` : hit.title}</strong>
        {hit.text && <p>{markedParts(hit.text, hit.marks).map(({ part, hit: match }, index) =>
          match ? <mark key={index}>{part}</mark> : part)}</p>}
        {hit.basis && <small>{hit.basis}</small>}
      </Link>)}
    </section>;
  });
}
