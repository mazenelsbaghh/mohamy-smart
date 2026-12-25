import { describe, expect, it } from 'vitest';
import { schedule, piastres, totals, periodStart } from './registerData';
import { officeQueue } from './officeQueue';

describe('Office ledger', () => {
  it('keeps every piastre and anchors installments on month-end', () => {
    const parts = schedule('١٠٠٫٠١', '2026-01-31', 3);
    expect(parts.map(p => p.due)).toEqual(['2026-01-31','2026-02-28','2026-03-31']);
    expect(parts.reduce((sum,p) => sum + piastres(p.amount),0)).toBe(10001);
    expect(piastres('1.001')).toBe(0);
    expect(schedule('100','2026-01-01',61)).toEqual([]);
  });
  it('handles cross-year windows and cash totals exactly', () => {
    expect(periodStart(1, '2027-01-02')).toBe('2026-12-27');
    expect(periodStart(2, '2027-01-02')).toBe('2027-01-01');
    expect(totals([0.1,0.2,-0.1].map((v,i) => ({id:String(i),income:v>0,description:'بيان',amount:Math.abs(v),day:'2026-12-01'}))))
      .toEqual([0.3,0.1,0.2]);
  });
  it('opens the corresponding payment and return registers', () => {
    const row = { title:'مراجعة',clientId:'x',clientName:'عميل',day:'2026-12-02' };
    const result = officeQueue({today:row.day, agenda:[],tasks:[],reminders:[],gaps:[],failedPapers:[],income:0,expense:0,
      dues:[{...row,id:'p',balance:12},{...row,id:'d'}]});
    expect(result.map(r => r.href)).toEqual(['/office?view=money&focus=p','/office?view=originals&focus=d']);
  });
});
