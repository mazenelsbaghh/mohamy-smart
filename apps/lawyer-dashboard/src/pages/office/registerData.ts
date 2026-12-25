import { addDays, addMonths, format, parseISO, startOfMonth } from 'date-fns';
import { cairoDay, numberLabel } from './officeQueue';

export type Section = 'money' | 'originals' | 'contacts';
export type ClientRef = { clientId: string; clientName: string };
export type FileRef = { id: string; title: string; number?: string };
export type Fee = ClientRef & { id: string; title: string; caseId?: string; agreementId: string; due: string; amount: number; paid: number };
export type Original = ClientRef & { caseId?: string; id: string; title: string; location: string; fromName: string; received: string; due?: string; returned?: string; recipient?: string };
export type Contact = ClientRef & { id: string; caseId?: string; day: string; channel: string; summary: string; followUp?: string; completedAt?: string };
export const channels = {Cash:'نقدي', Bank:'بنك', Wallet:'محفظة'};
export const categories = {General:'حركة عادية', Trust:'أمانة', Advance:'مصروف لحساب الموكل'};
export type Entry = { refundId?: string; caseId?: string; category?: keyof typeof categories; channel?: keyof typeof channels; voidReason?: string; id: string; clientId?: string; clientName?: string; day: string; income: boolean; amount: number; description: string; feeId?: string };
export type Register = { fees: Fee[]; originals: Original[]; contacts: Contact[]; ledger: Entry[] };
export type Action = { kind: 'fees' | 'cash' | 'originals' | 'contacts' } | { kind: 'pay'; fee: Fee } | { kind: 'return'; doc: Original };
export type Part = { due: string; amount: string };
export const titles = { fees: 'اتفاق أتعاب', cash: 'حركة خزينة', originals: 'استلام أصل', contacts: 'تسجيل تواصل', pay: 'تحصيل قسط', return: 'رد الأصل' };
export const money = (value: number) => numberLabel(value) + ' ج.م';
export function piastres(value: string) {
  const plain = value.trim().replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace('٫', '.').replaceAll('٬', '');
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(plain)) return 0;
  return Math.round(Number(plain) * 100);
}
export const remaining = (fee: Fee) => (Math.round(fee.amount * 100) - Math.round(fee.paid * 100)) / 100;
export function schedule(total: string, first: string, count: number): Part[] {
  if (!first || count < 1 || count > 60 || !Number.isInteger(count)) return [];
  const cents = piastres(total);
  const base = Math.floor(cents / count);
  return Array.from({ length: count }, (_, i) => ({
    due: format(addMonths(parseISO(first), i), 'yyyy-MM-dd'),
    amount: cents ? String((base + Number(i < cents % count)) / 100) : '',
  }));
}
export const periods = ['اليوم', 'آخر ٧ أيام', 'هذا الشهر'] as const;
export function periodStart(index: number, today = cairoDay(new Date())) {
  const day = parseISO(today);
  return format(index === 2 ? startOfMonth(day) : addDays(day, index === 1 ? -6 : 0), 'yyyy-MM-dd');
}
export function totals(rows: Entry[]) {
  const amounts = rows.filter(r => !r.voidReason && (!r.category || r.category === 'General')).reduce((sum, row) => {
    sum[row.income ? 0 : 1] += Math.round(row.amount * 100);
    return sum;
  }, [0, 0]);
  return [amounts[0] / 100, amounts[1] / 100, (amounts[0] - amounts[1]) / 100];
}
