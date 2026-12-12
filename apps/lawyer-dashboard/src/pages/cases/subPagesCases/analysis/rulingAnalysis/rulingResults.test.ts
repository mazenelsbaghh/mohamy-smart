import { describe, expect, it } from 'vitest';
import { extractSnippet } from '../workflowSummaryHelpers';
import { readRulingAppealResult, readRulingDefects } from './rulingResults';

describe('ruling analysis results', () => {
  it.each([
    { output: {}, expected: undefined },
    { output: { isAppealViable: 'false' }, expected: undefined },
    { output: { isAppealViable: false }, expected: false },
    { output: { isAppealViable: true }, expected: true },
  ])('reads viability from the reported boolean only ($expected)', ({ output, expected }) => {
    expect(readRulingAppealResult(output).viability).toBe(expected);
  });

  it('shows an omitted assessment with the saved conclusion in the case summary', () => {
    expect(extractSnippet('ruling-analysis', 4, { conclusion: 'صورة الحكم ناقصة' }))
      .toBe('لم يرد تقييم لجدوى الطعن في نتيجة التحليل. · صورة الحكم ناقصة');
  });

  it('distinguishes an empty evaluation from a missing or unreadable evaluation', () => {
    expect(readRulingDefects([])).toMatchObject({ findings: [], hasEvaluation: true });
    expect(readRulingDefects(undefined)).toMatchObject({ findings: [], hasEvaluation: false });
    expect(readRulingDefects([null, { description: ' ' }])).toMatchObject({ findings: [], hasEvaluation: false });
  });

  it('retains a reported zero while skipping empty entries in the grounds', () => {
    expect(readRulingAppealResult({ appealStrength: 0, recommendedGrounds: ['', null, 'بيان تاريخ الإعلان'] }))
      .toMatchObject({ strength: '0%', grounds: ['بيان تاريخ الإعلان'] });
  });
});
