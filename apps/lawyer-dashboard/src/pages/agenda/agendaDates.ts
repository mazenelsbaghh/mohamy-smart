import { parseDateTime, toZoned, fromDate } from '@internationalized/date';
import { cairoDay } from '../office/officeQueue';
import { isValid, parseISO } from 'date-fns';

export const agendaWeekStartsOn = 6;
export const agendaDayNumber = new Intl.DateTimeFormat('ar-EG', { day: 'numeric' });
export const agendaDayLabel = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
export const agendaTimeLabel = new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', hourCycle: 'h23', minute: '2-digit' });

export function agendaDayFromUrl(value: string | null) {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value))) return value;
  return cairoDay(new Date());
}

export const officeZone = 'Africa/Cairo';

// The calendar grid takes local Date fields. Keep real instants for storage and sorting.
export function officeClock(instant = new Date()) {
  const d = fromDate(instant, officeZone);
  return new Date(d.year, d.month - 1, d.day, d.hour, d.minute, d.second);
}

export function appointmentInstant(local: string) {
  return toZoned(parseDateTime(local), officeZone, 'reject').toAbsoluteString();
}

export function validAppointmentTime(value: string) {
  try { return Number.isFinite(Date.parse(appointmentInstant(value))); }
  catch { return false; }
}
