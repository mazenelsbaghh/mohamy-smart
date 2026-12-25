import { STATEMENT_VISIBLE_STEP_DEFS, DEFENSE_MEMO_STEP_DEFS, STATEMENT_OF_CLAIMS_STEP_DEFS, APPEAL_BRIEF_STEP_DEFS, ADMIN_COMPLAINT_STEP_DEFS, RULING_ANALYSIS_STEP_DEFS, LEGAL_WARNING_STEP_DEFS, EXEC_REQUEST_STEP_DEFS } from '../../../../components/analysisWorkflow/workflowConstants';
import React from'react';
import { IoFlash, IoDocumentTextOutline, IoBriefcaseOutline } from'react-icons/io5';
import { FaGavel, FaExclamationTriangle, FaBalanceScale, FaFileAlt } from'react-icons/fa';

export interface WorkflowCatalogItem {
 id: string;
 route: string;
 label: string;
 screenTitle: string;
 selectionTitle: string;
 description: string;
 totalSteps: number;
 stepLabels: readonly string[];
 icon: React.ComponentType<{ className?: string }>;
}

export const WORKFLOW_CATALOG: WorkflowCatalogItem[] = [
 {
 id:"defense-memo",
 route:"defense-memo",
 label:"إعداد مذكرة دفاع",
 screenTitle:"مذكرة الدفاع",
 selectionTitle:"مذكرة دفاع",
 description:"إنشاء مذكرة دفاع شاملة مع الدفوع الشكلية والموضوعية.",
 totalSteps: DEFENSE_MEMO_STEP_DEFS.length,
 stepLabels: DEFENSE_MEMO_STEP_DEFS.map(step => step.label),
 icon: IoFlash as React.ComponentType<{ className?: string }>
 },
 {
  id:"preparing-statement-of-claims",
  route:"preparing-statement-of-claims",
  label:"إعداد صحيفة دعوى",
 screenTitle:"صحيفة الدعوى",
  selectionTitle:"صحيفة دعوى",
  description:"إنشاء صحيفة دعوى كاملة مع جميع البيانات المطلوبة.",
  totalSteps: STATEMENT_VISIBLE_STEP_DEFS.length,
 stepLabels: STATEMENT_OF_CLAIMS_STEP_DEFS.map(step => step.label),
 icon: IoDocumentTextOutline as React.ComponentType<{ className?: string }>
 },
 {
 id:"appeal-brief",
 route:"appeal-brief",
 label:"صحيفة الاستئناف",
 screenTitle:"صحيفة الاستئناف",
 selectionTitle:"صحيفة الاستئناف",
 description:"إعداد صحيفة الاستئناف من استخراج بيانات الحكم وحتى التجميع النهائي.",
 totalSteps: APPEAL_BRIEF_STEP_DEFS.length,
 stepLabels: APPEAL_BRIEF_STEP_DEFS.map(step => step.label),
 icon: FaGavel as React.ComponentType<{ className?: string }>
 },
 {
 id:"admin-complaint",
 route:"admin-complaint",
 label:"شكوى",
 screenTitle:"الشكوى الإدارية",
 selectionTitle:"شكوى",
 description:"إعداد شكوى رسمية من التصنيف وحتى التجميع النهائي.",
 totalSteps: ADMIN_COMPLAINT_STEP_DEFS.length,
 stepLabels: ADMIN_COMPLAINT_STEP_DEFS.map(step => step.label),
 icon: FaExclamationTriangle as React.ComponentType<{ className?: string }>
 },
 {
 id:"ruling-analysis",
 route:"ruling-analysis",
 label:"تحليل حكم",
 screenTitle:"تحليل الحكم",
 selectionTitle:"تحليل حكم",
 description:"تحليل الحكم وتقييم العيوب وتقرير جدوى الطعن.",
 totalSteps: RULING_ANALYSIS_STEP_DEFS.length,
 stepLabels: RULING_ANALYSIS_STEP_DEFS.map(step => step.label),
 icon: FaBalanceScale as React.ComponentType<{ className?: string }>
 },
 {
 id:"legal-warning",
 route:"legal-warning",
 label:"إنذار رسمي",
 screenTitle:"الإنذار الرسمي",
 selectionTitle:"إنذار رسمي",
 description:"إعداد إنذار رسمي بالصيغة القانونية المصرية.",
 totalSteps: LEGAL_WARNING_STEP_DEFS.length,
 stepLabels: LEGAL_WARNING_STEP_DEFS.map(step => step.label),
 icon: FaFileAlt as React.ComponentType<{ className?: string }>
 },
 {
  id:"exec-request",
  route:"exec-request",
  label:"طلب تنفيذي",
 screenTitle:"الطلب التنفيذي",
  selectionTitle:"طلب تنفيذي",
  description:"إعداد عرائض الطلبات التنفيذية بمختلف أنواعها.",
  totalSteps: EXEC_REQUEST_STEP_DEFS.length,
 stepLabels: EXEC_REQUEST_STEP_DEFS.map(step => step.label),
  icon: IoBriefcaseOutline as React.ComponentType<{ className?: string }>
 }
];

export function getWorkflowCatalogItem(route: string): WorkflowCatalogItem | undefined {
 return WORKFLOW_CATALOG.find((w) => w.route === route);
}
