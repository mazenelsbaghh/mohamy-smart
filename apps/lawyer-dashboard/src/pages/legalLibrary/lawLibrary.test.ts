import { describe, expect, it } from 'vitest';
import { hitPath, markedParts } from './lawLibrary';

describe('law library links', () => {
  it('opens an article at its place and a ruling by its own page', () => {
    const hit = { group: 'law' as const, id: 'civil', item: '148 مكرر', title: '', text: '', marks: [] };
    expect(hitPath(hit)).toBe('/legal-library/laws/civil?item=148%20%D9%85%D9%83%D8%B1%D8%B1');
    expect(hitPath({ ...hit, item: null })).toBe('/legal-library/laws/civil');
    expect(hitPath({ ...hit, group: 'ruling', id: '21533' })).toBe('/legal-library/rulings/21533');
  });

  it('marks matched words and keeps the text as it is', () => {
    const text = 'يلتزم البائع بتسليم المبيع، للمشترى.';
    const parts = markedParts(text, ['المبيع', 'بتسليم']);
    expect(parts.map(({ part }) => part).join('')).toBe(text);
    expect(parts.filter(({ hit }) => hit).map(({ part }) => part)).toEqual(['بتسليم', 'المبيع']);
  });
});
