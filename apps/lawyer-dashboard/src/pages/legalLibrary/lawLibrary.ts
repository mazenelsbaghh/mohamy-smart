export type LibraryHit = {
  group: 'law' | 'ruling'; id: string; item?: string | null; title: string; text: string; marks: string[]; basis?: string | null;
};
export type LibraryList<T> = { on: boolean; items: T[] };
export type Book = { id: string; name: string; title: string; number: string; year: string; size: number };

export const lawPath = (id: string, item?: string | null) =>
  '/legal-library/laws/' + encodeURIComponent(id) + (item ? '?item=' + encodeURIComponent(item) : '');

export const hitPath = (hit: LibraryHit) =>
  hit.group === 'law' ? lawPath(hit.id, hit.item) : '/legal-library/rulings/' + encodeURIComponent(hit.id);

/** Splits a text at the words the search matched, so they can be marked without touching the wording. */
export function markedParts(text: string, marks: string[]) {
  const wanted = new Set(marks);
  return text.split(/([\p{L}\p{M}\p{N}_]+)/u).filter(Boolean).map(part => ({ part, hit: wanted.has(part) }));
}
