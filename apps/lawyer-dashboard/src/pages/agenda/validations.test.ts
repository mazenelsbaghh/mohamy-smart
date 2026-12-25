import { appointmentInstant, officeClock } from './agendaDates';
import { toAgendaDateTimeLocal } from './agendaFormValues';
import { describe, expect, it } from 'vitest';
import { actionSchema, sessionSchema } from './validations';

const date = '2026-12-09T10:00';
const status = 'Scheduled';
const forms = [
  { schema: sessionSchema, data: { type: 'Session', title: 'جلسة مدنية', sessionType: 'جلسة أولى', courtName: 'محكمة القاهرة' } },
  { schema: actionSchema, data: { type: 'Action', title: 'معاينة محل', actionType: 'Inspection', executionDetails: 'معاينة محل تجاري' } },
];

describe('Agenda time range validation', () => {
  it.each(forms)('allows an optional end and rejects an end before the start', ({ schema, data }) => {
    const item = { ...data, date, status };
    expect(schema.safeParse(item).success).toBe(true);
    expect(schema.safeParse({ ...item, endDate: '2026-12-09T11:00' }).success).toBe(true);
    expect(schema.safeParse({ ...item, endDate: '2026-12-09T09:00' })).toMatchObject({
      success: false,
      error: { issues: [expect.objectContaining({ path: ['endDate'] })] },
    });
  });

  it.each(forms)('rejects a date that cannot be converted to an ISO timestamp', ({ schema, data }) => {
    expect(schema.safeParse({ ...data, date: 'invalid', status })).toMatchObject({
      success: false,
      error: { issues: [expect.objectContaining({ path: ['date'] })] },
    });
  });
});

it('keeps Cairo midnight when saving, editing and displaying appointments', () => {
  const instant = appointmentInstant('2026-12-13T00:05');
  expect(instant).toBe('2026-12-12T22:05:00.000Z');
  expect(toAgendaDateTimeLocal(instant)).toBe('2026-12-13T00:05');
  expect(officeClock(new Date(instant)).getDate()).toBe(13);
});
