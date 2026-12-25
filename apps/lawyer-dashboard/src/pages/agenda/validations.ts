import { z } from 'zod';

import { validAppointmentTime as isDate, appointmentInstant } from './agendaDates';
const startDate = (requiredMessage: string) => z.string().min(1, requiredMessage)
  .refine(value => !value || isDate(value), 'أدخل تاريخ ووقت البداية بشكل صحيح');
const endDate = z.string().refine(value => !value || isDate(value), 'أدخل تاريخ ووقت النهاية بشكل صحيح').nullable().optional();
const endIsAfterStart = (data: { date: string; endDate?: string | null }) =>
  !data.endDate || !isDate(data.date) || !isDate(data.endDate) || appointmentInstant(data.endDate) >= appointmentInstant(data.date);
const dateOrderError = { message: 'وقت النهاية لا يمكن أن يكون قبل البداية', path: ['endDate'] };

export const sessionSchema = z.object({
  type: z.literal('Session'),
  title: z.string().trim().min(1, 'عنوان الجلسة مطلوب'),
  date: startDate('تاريخ الجلسة مطلوب'),
  endDate,
  status: z.enum(['Scheduled', 'Completed', 'Postponed', 'Cancelled'], { message: 'حالة الجلسة مطلوبة' }),
  sessionType: z.string().min(1, 'نوع الجلسة مطلوب'),
  courtName: z.string().min(1, 'اسم المحكمة مطلوب'),
  previousSessionId: z.string().nullable().optional(),
  postponementReason: z.string().nullable().optional(),
  previousDecision: z.string().nullable().optional(),
  assignedLawyerId: z.string().nullable().optional(),
}).refine(endIsAfterStart, dateOrderError)
  .refine(data => !data.previousSessionId || Boolean(data.postponementReason), {
    message: 'سبب التأجيل مطلوب عند ربط جلسة سابقة',
    path: ['postponementReason'],
  });

export type SessionFormData = z.infer<typeof sessionSchema>;

export const actionSchema = z.object({
  type: z.literal('Action'),
  title: z.string().trim().min(1, 'عنوان الإجراء مطلوب'),
  date: startDate('تاريخ الإجراء مطلوب'),
  endDate,
  status: z.enum(['Scheduled', 'Completed', 'Postponed', 'Cancelled'], { message: 'حالة الإجراء مطلوبة' }),
  actionType: z.enum(['Inspection', 'Execution'], { message: 'نوع الإجراء مطلوب' }),
  executionDetails: z.string().min(1, 'تفاصيل الإجراء مطلوبة'),
  location: z.string().nullable().optional(),
}).refine(endIsAfterStart, dateOrderError);

export type ActionFormData = z.infer<typeof actionSchema>;
