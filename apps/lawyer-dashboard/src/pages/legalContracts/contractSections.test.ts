import { describe, expect, it } from 'vitest';
import { findMatchingContractSection, hasPrintedHeading, isReviewSection, parseContractSections, replaceClauseBody } from './contractSections';

describe('generated contract review', () => {
  it('shows the preliminary clause once and keeps internal separators out of the index and print', () => {
    const content = [
      '=== عنوان_العقد ===', 'عقد إيجار محل', '',
      '=== افتتاحية_وأطراف ===', 'الطرف الأول: أحمد حسن', '',
      '=== البند_التمهيدي ===', 'البند التمهيدي', 'وصف العين محل العقد.', '',
      '=== بنود_العقد ===', '', 'البند الأول', 'تبدأ مدة العقد من تاريخ التوقيع.', '',
      '=== التوقيعات ===', 'الطرف الأول: …',
    ].join('\n');
    const sections = parseContractSections(content).filter(isReviewSection);

    expect(sections.map(section => section.title)).toEqual([
      'عنوان العقد', 'افتتاحية وأطراف', 'البند التمهيدي', 'البند الأول', 'التوقيعات',
    ]);
    expect(sections.find(section => section.title === 'البند التمهيدي')?.lines).toEqual(['وصف العين محل العقد.']);
    expect(sections.filter(hasPrintedHeading).map(section => section.title)).toEqual(['البند التمهيدي', 'البند الأول']);
  });

  it.each([
    {
      name: 'a clause with Windows line endings and preserved surrounding spacing',
      before: '=== الأطراف ===\r\nالطرف الأول: أحمد حسن  \r\n\r\nالبند الأول\r\nالأجرة شهرية.\r\n \r\n=== التوقيعات ===\r\nالطرف الأول: …\r\n',
      clause: 'البند الأول',
      edit: 'الأجرة ربع سنوية.\nتُسدد أول الشهر.',
      after: '=== الأطراف ===\r\nالطرف الأول: أحمد حسن  \r\n\r\nالبند الأول\r\nالأجرة ربع سنوية.\r\nتُسدد أول الشهر.\r\n \r\n=== التوقيعات ===\r\nالطرف الأول: …\r\n',
    },
    {
      name: 'an empty clause followed immediately by another heading',
      before: 'البند الأول\nالبند الثاني\nمواعيد التسليم.',
      clause: 'البند الأول',
      edit: 'وصف العين.',
      after: 'البند الأول\nوصف العين.\nالبند الثاني\nمواعيد التسليم.',
    },
    {
      name: 'a final heading without a trailing newline',
      before: '=== وصف العين ===',
      clause: 'وصف العين',
      edit: 'محل تجاري.',
      after: '=== وصف العين ===\nمحل تجاري.',
    },
  ])('changes only the selected text in $name', ({ before, clause, edit, after }) => {
    const section = parseContractSections(before).find(part => part.title === clause);
    expect(section).toBeDefined();
    expect(replaceClauseBody(before, section!, edit)).toBe(after);
  });

  it.each([
    { name: 'a moved clause with uniquely matching text', original: ['استلام المفاتيح', 'استلام المخزن'], latest: ['تسليم المحضر', 'استلام المفاتيح', 'استلام المخزن'], expected: 2 },
    { name: 'the same text repeated in the latest version', original: ['استلام المفاتيح', 'استلام المخزن'], latest: ['استلام المخزن', 'استلام المخزن'], expected: -1 },
    { name: 'the same text originally shared by two clauses', original: ['استلام المخزن', 'استلام المخزن'], latest: ['استلام المخزن', 'استلام المفاتيح'], expected: -1 },
    { name: 'a clause whose text changed under a repeated heading', original: ['استلام المفاتيح', 'استلام المخزن'], latest: ['استلام المفاتيح', 'تأكيد استلام المخزن'], expected: -1 },
  ])('finds a repeated heading safely for $name', ({ original, latest, expected }) => {
    const sections = (lines: string[]) => parseContractSections(lines.map(line => `=== التسليم ===\n${line}`).join('\n'));

    expect(findMatchingContractSection(sections(original), 1, sections(latest))).toBe(expected);
  });
});
