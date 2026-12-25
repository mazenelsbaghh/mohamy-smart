import { fromDate, toCalendarDateTime } from '@internationalized/date';
import { officeZone } from './agendaDates';
import type { Ref } from 'react';
import type { ActionFormData, SessionFormData } from './validations';

type AgendaFormData = SessionFormData | ActionFormData;
type AgendaCommonDraft = Pick<AgendaFormData, 'title' | 'date' | 'endDate' | 'status'>;

export type AgendaFormHandle = { getDraft: () => AgendaFormData };

export type AgendaDraftProps<FormData extends AgendaFormData> = {
  draft?: Partial<FormData>;
  ref: Ref<AgendaFormHandle>;
};

export type AgendaDrafts = {
  common?: AgendaCommonDraft;
  session?: { caseId: string; fields: SessionFormData };
  action?: ActionFormData;
};

export function captureAgendaDraft(drafts: AgendaDrafts, form: AgendaFormData, caseId: string): AgendaDrafts {
  const { title, date, endDate, status } = form;
  const common = { title, date, endDate, status };
  return form.type === 'Session'
    ? { ...drafts, common, session: { caseId, fields: form } }
    : { ...drafts, common, action: form };
}

export function sessionDraftForCase(drafts: AgendaDrafts, caseId: string): Partial<SessionFormData> {
  const session = drafts.session;
  if (!session || session.caseId === caseId) return { ...session?.fields, ...drafts.common };

  const { courtName, sessionType } = session.fields;
  return { courtName, sessionType, ...drafts.common };
}

export function toAgendaDateTimeLocal(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return toCalendarDateTime(fromDate(date, officeZone)).toString().slice(0, 16);
}

export function withSavedOption(options: readonly string[], saved?: string | null): readonly string[] {
  return saved && !options.includes(saved) ? [saved, ...options] : options;
}
