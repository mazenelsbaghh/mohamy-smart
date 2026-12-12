import { addDays, format } from 'date-fns';
export type Kind = 'paperFollowUp' | 'poaEnd';

export function followUpLabel(kind: Kind, date?: string, now = new Date()) {
  if (!date) return '';
  const today = format(now, 'yyyy-MM-dd');
  if (kind === 'paperFollowUp') {
    if (date < today) return 'تأخرت المتابعة';
    return date === today ? 'المتابعة اليوم' : 'المتابعة ' + date;
  }
  if (date < today) return 'تجاوز تاريخ الانتهاء المسجّل';
  if (date === today) return 'تاريخ الانتهاء اليوم';
  return date <= format(addDays(now, 30), 'yyyy-MM-dd') ? 'ينتهي قريبًا · ' + date : 'تاريخ الانتهاء ' + date;
}
