import { describe, expect, it } from 'vitest';
import { conflicts, officeQueue, queueGroups, type Appointment, type Board } from './officeQueue';

const today = '2026-12-12';
function meeting(id: string, hour: string, end?: string): Appointment {
  return { id, title: 'جلسة', caseTitle: 'دعوى', caseId: 'file', date: today + 'T' + hour + ':00Z',
    endDate: end && today + 'T' + end + ':00Z' };
}

describe('Office follow-up', () => {
  it('flags simultaneous starts and nested hearings without flagging adjacent appointments', () => {
    const meetings = [meeting('later','11:00'), meeting('inner','10:00'), meeting('long','09:00','11:00'),
      meeting('early','09:30','09:45'), meeting('a','12:00'), meeting('b','12:00')];
    expect([...conflicts(meetings)].sort()).toEqual(['a','b','early','inner','long']);
  });
  it('groups by Cairo date, with completed tasks excluded from overdue', () => {
    const board: Board = {
      today, income: 0, expense: 0, failedPapers: [], gaps: [],
      agenda: [meeting('a','22:10'),meeting('b','10:00')],
      tasks: [{ id:'task', date:'2026-12-10', title:'مراجعة', completedAt:today, version:'v1' }],
      reminders: [{ kind:'poaEnd', date:'2026-12-11', id:'p', title:'توكيل' },
        { kind:'paperFollowUp', date:today, id:'s', title:'ورقة' }],
    };
    const groups = queueGroups(officeQueue(board), today);
    expect(groups.map(g => g.rows.map(r => r.key))).toEqual([['poaEndp'],['agenda-b','paperFollowUps'],['agenda-a'],[],['task-task']]);
    expect(groups[2].rows[0].href).toBe('/agenda?date=2026-12-13');
  });
});
