import { cloneElement, isValidElement, type HTMLAttributes, type PropsWithChildren } from 'react';
import type { EventWrapperProps } from 'react-big-calendar';
import { LuClipboardList, LuScale } from 'react-icons/lu';
import { AGENDA_STATUS_OPTIONS, type AgendaItem } from '../../../types/agenda';

export type AgendaCalendarEvent = {
  id: AgendaItem['id'];
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  resource: AgendaItem;
};

export function AppointmentContent({ event }: { event: AgendaCalendarEvent }) {
  const appointment = event.resource;
  const isSession = appointment.type === 'Session';
  const status = AGENDA_STATUS_OPTIONS.find(option => option.key === appointment.status)?.label ?? appointment.status;
  return (
    <span dir="rtl" className="flex h-full w-full flex-col overflow-hidden p-0.5 text-inherit">
      <span className="mb-0.5 flex items-center gap-1">
        <span dir="ltr" className="hidden opacity-80 sm:inline-flex" aria-hidden>
          {isSession ? <LuScale size={10} /> : <LuClipboardList size={10} />}
        </span>
        <span className="truncate text-[11px] font-semibold leading-tight sm:text-xs">{event.title}</span>
      </span>
      <span className="mt-0.5 hidden flex-wrap gap-1 sm:flex">
        <span className="max-w-[80px] truncate rounded border border-current px-1 text-[9px] font-medium opacity-90">{status}</span>
        {isSession && appointment.courtName && (
          <span className="max-w-[80px] truncate rounded border border-current px-1 text-[9px] font-medium opacity-90">{appointment.courtName}</span>
        )}
      </span>
    </span>
  );
}

export function AppointmentTrigger({ children, event }: PropsWithChildren<EventWrapperProps<AgendaCalendarEvent>>) {
  if (!isValidElement<HTMLAttributes<HTMLElement> & { 'data-agenda-event'?: string }>(children)) return children;
  return cloneElement(children, {
    role: 'button',
    tabIndex: 0,
    'aria-label': event.title,
    'aria-haspopup': 'dialog',
    'data-agenda-event': event.id,
    onKeyDown: keyboardEvent => {
      if (keyboardEvent.key !== 'Enter' && keyboardEvent.key !== ' ') return;
      keyboardEvent.preventDefault();
      if (!keyboardEvent.repeat) keyboardEvent.currentTarget.click();
    },
  });
}

export function AppointmentListButton({ event }: { event: AgendaCalendarEvent }) {
  return (
    <button type="button" className="block w-full text-start" aria-label={event.title} aria-haspopup="dialog" data-agenda-event={event.id}>
      <AppointmentContent event={event} />
    </button>
  );
}
