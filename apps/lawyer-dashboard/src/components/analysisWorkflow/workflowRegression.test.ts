import { expect, it } from 'vitest';
import { parseCaseFacts } from './analysisFacts';
import { draftWarnings } from './draftChecks';
import { stageHint } from './stageGuide';

it('keeps a receipt number inside its fact', () => {
  expect(parseCaseFacts('١- إيصال رقم ٢٠٢.\n٢- واقعة ثانية.\n٣- واقعة ثالثة.')).toEqual(['١- إيصال رقم ٢٠٢.', '٢- واقعة ثانية.', '٣- واقعة ثالثة.']);
});
it('flags unresolved fields, party capacity and unsupported venue', () => {
  expect(draftWarnings('السيد / شركة الاختبار. لم يُحدَّد في الملف. موطن المدعى عليها خارج دائرة المحكمة')).toHaveLength(3);
});
it('distinguishes approval from draft review', () => {
  expect(stageHint({ isReadOnly: false, workflowId: 1, runId: 2, approvedAt: '2026-12-13T07:30:00Z' }, 'المذكرة النهائية')).toContain('تم اعتماد');
});
