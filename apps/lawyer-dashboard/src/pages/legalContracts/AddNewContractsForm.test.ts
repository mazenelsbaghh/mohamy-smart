import { describe, expect, it } from 'vitest';
import { parseGeneratedContractSuggestions } from './contractSuggestionParser';

describe('parseGeneratedContractSuggestions', () => {
 it('parses JSON wrapped in markdown fences', () => {
 const parsed = parseGeneratedContractSuggestions(`
\`\`\`json
{
 "assetDescription": "وصف العين",
 "paymentTerms": "دفعة مقدمة",
 "partyObligations": ["التزام أول"]
}
\`\`\`
`);

 expect(parsed?.assetDescription).toBe('وصف العين');
 expect(parsed?.partyObligations).toEqual(['التزام أول']);
 });

 it('repairs trailing commas and raw newlines inside strings', () => {
 const parsed = parseGeneratedContractSuggestions(`{
 "customClauses": "البند الأول
البند الثاني",
 "jurisdiction": "محاكم القاهرة",
}`);

 expect(parsed?.customClauses).toBe('البند الأول\nالبند الثاني');
 expect(parsed?.jurisdiction).toBe('محاكم القاهرة');
 });

 it('extracts the first balanced JSON object from surrounding text', () => {
 const parsed = parseGeneratedContractSuggestions(`
هذه هي البنود:
{
 "guarantees": "شرط جزائي",
 "terminationTerms": "فسخ بعد إنذار"
}
تم.
`);

 expect(parsed?.guarantees).toBe('شرط جزائي');
 expect(parsed?.terminationTerms).toBe('فسخ بعد إنذار');
 });

 it('keeps obligations assigned by party and ignores non-text field values', () => {
   const parsed = parseGeneratedContractSuggestions(JSON.stringify({
     clientObligations: ['تسليم العين', 'تسليم المفاتيح'],
     partyObligations: [null, ['محضر التسليم', 4, 'مراجعة المستندات']],
     paymentTerms: { amount: 5000 },
   }));

   expect(parsed).toEqual({
     clientObligations: 'تسليم العين\nتسليم المفاتيح',
     partyObligations: ['', 'محضر التسليم\nمراجعة المستندات'],
   });
 });

 it('preserves punctuation inside a valid suggestion', () => {
   const originalClause = 'وقّع على النموذج “أ”, ثم احفظ النص كما هو.';
   const parsed = parseGeneratedContractSuggestions(JSON.stringify({ customClauses: originalClause }));

   expect(parsed?.customClauses).toBe(originalClause);
 });
});
