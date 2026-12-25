import { describe, expect, it } from'vitest';
import { calculateCourtFees } from'./courtFesEngine';
import { CIVIL_UNKNOWN_FEE_PRESETS } from'./courtFeesData';
import type { CourtFeesFormValues } from'./courtFeesTypes';

const civilClaim = (lawsuitAmount: number) =>
 calculateCourtFees({ toolId:'civil-known', values: { lawsuitAmount } as CourtFeesFormValues });
const amount = (result: ReturnType<typeof civilClaim>, label: string) =>
 result.fees.find(fee => fee.label === label)?.amount;

describe('دعوى مدني معلومة القيمة', () => {
 it.each([
 [100001,'الجزئية','fixed-partial'],
 [200000,'الجزئية','fixed-partial'],
 [200001,'الابتدائية','fixed-total'],
 ] as const)('sends %i to the court of its value with that court\'s fixed items', (value, court, preset) => {
 const result = civilClaim(value);
 const expected = CIVIL_UNKNOWN_FEE_PRESETS[preset];
 expect(result.jurisdiction).toContain(court);
 expect(amount(result,'أتعاب المحاماة')).toBe(expected.attorneyFee);
 expect(amount(result,'ضريبة القيمة المضافة')).toBe(expected.vat);
 expect(amount(result,'ضريبة المهن')).toBe(expected.professionTax);
 });

 it('names the source of the limit and the rule for older claims', () => {
 const notes = civilClaim(50000).notes.join(' ');
 expect(notes).toContain('القانون ١٥٧ لسنة ٢٠٢٤');
 expect(notes).toContain('قبل ١ أكتوبر ٢٠٢٤');
 });

 it('warns only when the old and new limits disagree', () => {
 const warns = (value: number) => civilClaim(value).notes.some(note => note.startsWith('لو رُفعت'));
 expect([100000, 150000, 200000, 200001].map(warns)).toEqual([false, true, true, false]);
 });
});
