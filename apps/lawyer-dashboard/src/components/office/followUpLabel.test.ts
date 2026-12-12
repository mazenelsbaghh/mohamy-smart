import { describe, expect, it } from 'vitest';
import { followUpLabel } from './followUpLabel';

describe('office reminders by local calendar day', () => {
  const noon = new Date(2026, 11, 12, 12);
  it.each([
    ['paperFollowUp', undefined, ''],
    ['paperFollowUp', '2026-12-11', 'تأخرت المتابعة'],
    ['paperFollowUp', '2026-12-12', 'المتابعة اليوم'],
    ['poaEnd', '2026-12-12', 'تاريخ الانتهاء اليوم'],
    ['poaEnd', '2027-01-11', 'ينتهي قريبًا · 2027-01-11'],
    ['poaEnd', '2027-01-12', 'تاريخ الانتهاء 2027-01-12'],
  ] as const)('labels %s for %s', (kind, date, expected) => {
    expect(followUpLabel(kind, date, noon)).toBe(expected);
  });
});
