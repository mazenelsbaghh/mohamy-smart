import { expect, it } from 'vitest';
import { documentSignals } from './extractSignals';
it('suggests parties, dates and numbers without duplicate dates',()=>{
  expect(documentSignals('الطرف الأول أحمد حسن\n٣ ديسمبر ٢٠٢٦\nالقضية رقم ٤٥ لسنة ٢٠٢٥\n3 ديسمبر 2026')).toEqual([
    {label:'أطراف محتملة',items:['أحمد حسن']},
    {label:'تواريخ',items:['3 ديسمبر 2026']},
    {label:'أرقام',items:['رقم 45 لسنة 2025']},
  ]);
  expect(documentSignals('')).toEqual([]);
});

it('rejects invalid calendar dates in Arabic, ISO and numeric text',()=>{
  expect(documentSignals('35/19/2026 ٣١ أبريل ٢٠٢٥ 2025-02-29 29/2/2024 2026-12-31')).toEqual([
    {label:'تواريخ',items:['29/2/2024','2026-12-31']},
  ]);
});

it('keeps a date-shaped file reference separate from the hearing date',()=>{
  const groups = documentSignals('ملف رقم 12/03/2024 بتاريخ 22/03/2024');
  expect(groups.find(group=>group.label==='تواريخ')?.items).toEqual(['22/03/2024']);
  expect(groups.find(group=>group.label==='مراجع محتملة')?.items).toEqual(['12/03/2024']);
});
