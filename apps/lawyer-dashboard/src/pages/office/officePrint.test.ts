import { expect, it } from 'vitest';
import { statement } from './officePrint';
import { money } from './registerData';

it('prints the outstanding amount, omits void entries and preserves refunds', () => {
  const fee = { id:'a', agreementId:'1', title:'أتعاب', clientId:'c', clientName:'موكل',
    due:'2026-12-13', amount:100.15, paid:40.05 };
  const entry = {id:'x', description:'دفعة', day:fee.due, amount:50, income:true};
  const [fees, ledger] = statement([fee], [entry, {...entry,id:'y',amount:-9.95}, {...entry,id:'z',voidReason:'خطأ'}]);
  expect(fees.rows[0].at(-1)).toBe(money(60.1));
  expect(ledger.rows.map(row=>row.slice(-2))).toEqual([['قبض',money(50)], ['رد دفعة',money(9.95)]]);
});
