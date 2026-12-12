import { format, isValid, parseISO } from 'date-fns';

export const agendaWeekStartsOn = 6;
export const agendaDayNumber = new Intl.DateTimeFormat('ar-EG', { day: 'numeric' });
export const agendaDayLabel = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
export const agendaTimeLabel = new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit' });

export function agendaDayFromUrl(value: string | null) {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value))) return value;
  return format(new Date(), 'yyyy-MM-dd');
}
