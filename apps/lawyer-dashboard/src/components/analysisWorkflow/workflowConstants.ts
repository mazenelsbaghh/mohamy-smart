import React from 'react';
import {
  IoCheckmarkCircle,
  IoDocumentTextOutline,
  IoFlash,
  IoList,
  IoBriefcaseOutline,
  IoPeopleOutline,
  IoShieldCheckmarkOutline,
  IoReaderOutline,
  IoListOutline,
  IoLibraryOutline,
} from 'react-icons/io5';

export interface StepMeta {
  id: number;
  label: string;
  icon: React.ReactNode;
}

/** @deprecated Use DEFENSE_MEMO_STEP_DEFS instead */
export const DEFENSE_MEMO_STEPS = [
  'مراجعة الوقائع',
  'التحليل القانوني',
  'تحليل الدفوع',
  'صياغة الطلبات',
  'تجميع المذكرة النهائية'
];

export const DEFENSE_MEMO_STEP_DEFS: StepMeta[] = [
  { id: 1, label: 'مراجعة الوقائع', icon: React.createElement(IoDocumentTextOutline) },
  { id: 2, label: 'التحليل القانوني', icon: React.createElement(IoFlash) },
  { id: 3, label: 'الدفوع', icon: React.createElement(IoList) },
  { id: 4, label: 'الطلبات', icon: React.createElement(IoBriefcaseOutline) },
  { id: 5, label: 'المذكرة النهائية', icon: React.createElement(IoCheckmarkCircle) },
];

export const STATEMENT_OF_CLAIMS_STEP_DEFS: StepMeta[] = [
  { id: 1, label: 'مراجعة الوقائع', icon: React.createElement(IoDocumentTextOutline) },
  { id: 2, label: 'نوع الدعوى', icon: React.createElement(IoFlash) },
  { id: 3, label: 'الأطراف', icon: React.createElement(IoPeopleOutline) },
  { id: 4, label: 'الموضوع', icon: React.createElement(IoReaderOutline) },
  { id: 5, label: 'الوقائع', icon: React.createElement(IoList) },
  { id: 6, label: 'الأساس القانوني', icon: React.createElement(IoShieldCheckmarkOutline) },
  { id: 7, label: 'الطلبات', icon: React.createElement(IoBriefcaseOutline) },
  { id: 8, label: 'الصحيفة', icon: React.createElement(IoCheckmarkCircle) },
];

export const APPEAL_BRIEF_STEP_DEFS: StepMeta[] = [
  { id: 1, label: 'مراجعة الوقائع', icon: React.createElement(IoDocumentTextOutline) },
  { id: 2, label: 'بيانات الحكم', icon: React.createElement(IoDocumentTextOutline) },
  { id: 3, label: 'تحليل الأسباب', icon: React.createElement(IoFlash) },
  { id: 4, label: 'أوجه الطعن', icon: React.createElement(IoListOutline) },
  { id: 5, label: 'الطلبات', icon: React.createElement(IoBriefcaseOutline) },
  { id: 6, label: 'السند القانوني', icon: React.createElement(IoLibraryOutline) },
  { id: 7, label: 'صحيفة الاستئناف', icon: React.createElement(IoCheckmarkCircle) },
];

/** @deprecated Use ADMIN_COMPLAINT_STEP_DEFS instead */
export const ADMIN_COMPLAINT_STEPS = [
  'التصنيف',
  'مسودة الوقائع',
  'تحليل المخالفات',
  'صياغة الطلبات',
  'تجميع الشكوى النهائية'
];

export const ADMIN_COMPLAINT_STEP_DEFS: StepMeta[] = [
  { id: 1, label: 'مراجعة الوقائع', icon: React.createElement(IoDocumentTextOutline) },
  { id: 2, label: 'بيانات الجهة والأساس', icon: React.createElement(IoDocumentTextOutline) },
  { id: 3, label: 'سرد الوقائع', icon: React.createElement(IoListOutline) },
  { id: 4, label: 'تحليل المخالفات', icon: React.createElement(IoFlash) },
  { id: 5, label: 'صياغة الطلبات', icon: React.createElement(IoBriefcaseOutline) },
  { id: 6, label: 'الشكوى النهائية', icon: React.createElement(IoCheckmarkCircle) },
];

export const RULING_ANALYSIS_STEP_DEFS: StepMeta[] = [
  { id: 1, label: 'مراجعة الوقائع', icon: React.createElement(IoDocumentTextOutline) },
  { id: 2, label: 'منطوق الحكم', icon: React.createElement(IoDocumentTextOutline) },
  { id: 3, label: 'أسباب الحكم', icon: React.createElement(IoListOutline) },
  { id: 4, label: 'تقييم العيوب', icon: React.createElement(IoFlash) },
  { id: 5, label: 'خلاصة الطعن', icon: React.createElement(IoCheckmarkCircle) },
];

/** @deprecated Use LEGAL_WARNING_STEP_DEFS instead */
export const LEGAL_WARNING_STEPS = [
  'التصنيف والتحليل',
  'صياغة الإنذار',
  'تجميع الإنذار النهائي'
];

export const LEGAL_WARNING_STEP_DEFS: StepMeta[] = [
  { id: 1, label: 'مراجعة الوقائع', icon: React.createElement(IoDocumentTextOutline) },
  { id: 2, label: 'تصنيف الإنذار', icon: React.createElement(IoDocumentTextOutline) },
  { id: 3, label: 'صياغة المتن', icon: React.createElement(IoFlash) },
  { id: 4, label: 'الإنذار النهائي', icon: React.createElement(IoCheckmarkCircle) },
];

export const EXEC_REQUEST_STEP_DEFS: StepMeta[] = [
  { id: 1, label: 'مراجعة الوقائع', icon: React.createElement(IoDocumentTextOutline) },
  { id: 2, label: 'تصنيف الطلب', icon: React.createElement(IoDocumentTextOutline) },
  { id: 3, label: 'صياغة المبررات', icon: React.createElement(IoFlash) },
  { id: 4, label: 'الطلب النهائي', icon: React.createElement(IoCheckmarkCircle) },
];

export const WORKFLOW_TAB_PROPS = {
  disableAnimation: true,
  variant: 'light' as const,
  color: 'primary' as const,
};

export const STATEMENT_VISIBLE_STEP_INDEXES = [0, 1, 2, 3, 5, 6, 7] as const;
export const STATEMENT_VISIBLE_STEP_DEFS = STATEMENT_VISIBLE_STEP_INDEXES.map((stepIndex) => {
  const step = STATEMENT_OF_CLAIMS_STEP_DEFS[stepIndex];
  return stepIndex === 3 ? { ...step, label: 'موضوع الدعوى ووقائعها' } : step;
});
