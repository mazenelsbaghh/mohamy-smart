import type { Reminder } from '../../hooks/useOfficeReminders';

export type Task = {
  isDeadline?: boolean; id: string; title: string; notes?: string; date: string; time?: string; caseId?: string;
  clientId?: string; caseTitle?: string; completedAt?: string; version: string;
};
export type Appointment = { session?: boolean; id: string; title: string; date: string; endDate?: string; caseId: string; caseTitle: string };
export type Gap = { id: string; title: string; number: string; client: boolean; facts: boolean; court: boolean; power: boolean };
export type Board = {
  completedCount?:number; gapCount?:number; today: string; tasks: Task[]; agenda: Appointment[]; reminders: Reminder[]; gaps: Gap[];
  failedPapers: { id: string; target: string; number?: string }[];
  stale?: { id: string; title: string; number: string; last: string }[];
  dues?: { id: string; title: string; day: string; clientId: string; clientName: string; balance?: number | null }[];
  income: number; expense: number;
};
export type Activity = { id: string; resource: string; label: string; operation: string; occurredAt: string };
export type QueueItem = {
  key: string; sessionId?:string; kind: string; action?: string; title: string; day: string; time?: string; href?: string;
  conflict?: boolean; note?: string; caseName?: string; task?: Task;
};

const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' });
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const cairoDay = (date: Date) => dayFormat.format(date);
export const numberLabel = (n: number) => n.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
export function dateLabel(day: string) {
  return dateFormat.format(new Date(day + 'T12:00:00Z'));
}
export function missing(gap: Gap) {
  return [gap.power && 'التوكيل المرتبط ملغى', gap.client && 'ربط الموكل', gap.court && 'اسم المحكمة', gap.facts && 'تسجيل الوقائع'].filter(Boolean).join(' · ');
}
// A missing end time blocks only the instant we actually know.
export function conflicts(appointments: Appointment[]) {
  const flagged = new Set<string>();
  let last: { id: string; end: number } | undefined;
  for (const item of [...appointments].sort((a,b) => Date.parse(a.date) - Date.parse(b.date))) {
    const start = Date.parse(item.date);
    const end = Math.max(start + 1, Date.parse(item.endDate || item.date) || start);
    if (last && last.end > start) {
      flagged.add(last.id);
      flagged.add(item.id);
    }
    if (!last || end > last.end) last = { id: item.id, end };
  }
  return flagged;
}
export function officeQueue(board: Board) {
  const overlaps = conflicts(board.agenda);
  const rows: QueueItem[] = [];
  for (const a of board.agenda) {
    const date = new Date(a.date);
    const day = cairoDay(date);
    rows.push({ key: 'agenda-' + a.id, sessionId:a.session && day <= board.today ? a.id : undefined, title: a.title, day, conflict: overlaps.has(a.id), time: clock.format(date), caseName: a.caseTitle,
      kind: day < board.today ? 'موعد لم تُحدّث حالته' : 'الأجندة', href: '/agenda?date=' + day });
  }
  for (const r of board.reminders) {
    const power = r.kind === 'poaEnd';
    rows.push({ key: r.kind + r.id, title: r.title, day: r.date, kind: power ? 'تاريخ انتهاء مسجّل' : 'متابعة إعلان',
      href: (power ? '/legal-library/power-of-attorneys?power=' : '/process-server-papers?paper=') + encodeURIComponent(r.id) });
  }
  for (const d of board.dues ?? []) {
    const fee = d.balance != null;
    rows.push({ key: 'due-' + d.id, title:d.title, day:d.day, caseName:d.clientName,
      action: fee ? 'تحصيل القسط' : 'رد الأصل', kind: fee ? 'تحصيل · ' + numberLabel(d.balance!) + ' ج.م' : 'رد أصل مستند',
      href: '/office?view=' + (fee ? 'money' : 'originals') + '&focus=' + encodeURIComponent(d.id) });
  }
  for (const t of board.tasks) {
    rows.push({ key: 'task-' + t.id, kind: t.isDeadline ? 'ميعاد قانوني' : 'مهمة', task: t, title: t.title, day: t.date.slice(0, 10),
      time: t.time?.slice(0, 5), note: t.notes, caseName: t.caseTitle || (t.clientId ? 'سجل التواصل' : undefined),
      href: t.caseId ? '/cases/' + encodeURIComponent(t.caseId) : t.clientId ? '/clients/' + t.clientId + '?tab=contacts' : undefined });
  }
  return rows.sort((a, b) => a.day.localeCompare(b.day) || (a.time || '99').localeCompare(b.time || '99'));
}
export function queueGroups(rows: QueueItem[], today: string) {
  const next = new Date(today + 'T12:00:00Z');
  next.setUTCDate(next.getUTCDate() + 1);
  const tomorrow = next.toISOString().slice(0, 10);
  const open = rows.filter(row => !row.task?.completedAt);
  return [
    { name: 'متأخر', rows: open.filter(r => r.day < today) },
    { name: 'اليوم', rows: open.filter(r => r.day === today) },
    { name: 'غدًا', rows: open.filter(r => r.day === tomorrow) },
    { name: 'لاحقًا', rows: open.filter(r => r.day > tomorrow) },
    { name: 'مهام منجزة', rows: rows.filter(r => r.task?.completedAt)
      .sort((a,b) => Date.parse(b.task!.completedAt!) - Date.parse(a.task!.completedAt!)) },
  ];
}
