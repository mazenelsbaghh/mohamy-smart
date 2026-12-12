import { describe, expect, it } from 'vitest';
import { extractSnippet } from '../workflowSummaryHelpers';
import { readAppealFindings, readAppealRequests, readAppealSources } from './appealResults';

describe('appeal results', () => {
  it.each([
    [{ proceduralRequests: [], requests: ['إثبات تاريخ الإعلان'] }, ['إثبات تاريخ الإعلان']],
    [{ proceduralRequests: ['قبول الاستئناف شكلاً'], substantiveRequests: [{ request: 'إعادة النظر في الحكم' }], urgentRequests: [null, ' '] }, ['قبول الاستئناف شكلاً', 'إعادة النظر في الحكم']],
    [{ proceduralRequests: [], substantiveRequests: [], urgentRequests: [] }, []],
  ])('lists only displayable requests from stored output %#', (output, texts) => {
    expect(readAppealRequests(output).map(item => item.text)).toEqual(texts);
  });

  it('retains saved findings when the preferred findings list is empty', () => {
    expect(readAppealFindings({ potentialGroundsList: [null, ' '], legalFlaws: ['عدم بيان تاريخ الإعلان'] }))
      .toEqual([{ text: 'عدم بيان تاريخ الإعلان' }]);
  });

  it('shows saved request text in the case summary when the categorized list is empty', () => {
    expect(extractSnippet('appeal-brief', 4, {
      SubstantiveRequests: [],
      Requests: ['إثبات تاريخ الإعلان'],
    })).toBe('إثبات تاريخ الإعلان');
  });

  it('keeps saved citations and notes together and omits empty reference groups', () => {
    const sources = readAppealSources({ legalBasis: [null, {}, {
      verbatimArticles: [{ law: 'قانون المرافعات', articleNo: 10, text: 'نص محفوظ' }],
      cassationPrinciples: [null],
      applicationNotes: 'ملاحظة من المسودة',
    }] });
    expect(sources).toEqual([{
      articles: [{ text: 'قانون المرافعات · المادة رقم 10', details: 'نص محفوظ' }],
      principles: [],
      notes: 'ملاحظة من المسودة',
    }]);
  });
});
