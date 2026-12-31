export type StageProgress = {
  runId: string | number | null;
  workflowId: number | null;
  isReadOnly: boolean;
  pendingDefenses?: number;
  needsApproval?: boolean;
  approvedAt?: string | null;
  lastCompletedStep?: number;
  stageConflicts?: { stepNumber: number; message: string }[];
  activeRequests?: { stepNumber: number; status: string }[];
  outputs?: unknown;
};

const guidance: Record<string,string> = {
 'مراجعة الوقائع':'حدّد الوقائع اللي هتبني عليها المستند، وأضف أي واقعة ناقصة.',
 'التحليل القانوني':'طابق ملخص الوقائع بالأدلة، وراجع أي نقطة محتاجة تأكيد.',
 'الدفوع':'حلّل الدفوع المطلوبة وحدّد اللي هيدخل المذكرة.',
 'الطلبات':'راجع صياغة الطلبات وحدّد المطلوب إدراجه.',
 'المذكرة النهائية':'اقرأ المذكرة وعدّل الصياغة قبل الاعتماد.',
 'نوع الدعوى':'راجع نوع الدعوى والمحكمة المختصة.',
 'الأطراف':'طابق أسماء الأطراف وصفاتهم مع المستندات.',
 'موضوع الدعوى ووقائعها':'راجع موضوع الدعوى وتسلسل الأحداث والتواريخ.',
 'الأساس القانوني':'راجع صلة النصوص بكل واقعة في الدعوى.',
 'بيانات الحكم':'طابق رقم الحكم وتاريخه والمحكمة مع الأصل.',
 'تحليل الأسباب':'راجع أسباب الحكم والعيوب المحتملة في كل سبب.',
 'أوجه الطعن':'راجع كل وجه طعن وسنده من أوراق القضية.',
 'السند القانوني':'راجع السند المؤيد لكل طلب قبل صياغة الصحيفة.',
 'بيانات الجهة والأساس':'تأكد من الجهة المختصة وسبب تقديم الشكوى.',
 'سرد الوقائع':'راجع تسلسل الوقائع من أول حدث لآخر إجراء.',
 'تحليل المخالفات':'طابق كل مخالفة بالدليل المؤيد لها.',
 'صياغة الطلبات':'راجع المطلوب من الجهة وصياغة كل طلب.',
 'منطوق الحكم':'طابق نص المنطوق مع الحكم الأصلي.',
 'أسباب الحكم':'راجع الأسانيد اللي اعتمدت عليها المحكمة.',
 'تقييم العيوب':'راجع كل عيب محتمل وأثره على الحكم.',
 'خلاصة الطعن':'راجع الخلاصة ونقاط القوة والمخاطر قبل استخدامها.',
 'تصنيف الإنذار':'تأكد من نوع الإنذار والأطراف والالتزام المطلوب.',
 'صياغة المتن':'راجع نص الإنذار والمهلة المطلوبة.',
 'تصنيف الطلب':'تأكد من نوع الطلب والسند التنفيذي.',
 'صياغة المبررات':'راجع مبررات التنفيذ والمستندات المؤيدة.',
};

export function stageStatus(flow: StageProgress, step: number, defense: boolean) {
  const n = defense && step >= 3 ? step + 1 : step;
  const conflict = flow.stageConflicts?.find(c => c.stepNumber === n);
  const running = flow.activeRequests?.some(a => a.stepNumber === n && ['Processing','Queued','Running'].includes(a.status));
  const complete = (flow.lastCompletedStep ?? 0) >= Math.max(n,1);
  const pending = defense && step === 2 && flow.pendingDefenses ? flow.pendingDefenses.toLocaleString('ar-EG') + ' بحاجة لتحليل' :
    defense && step === 4 && flow.needsApproval ? 'مسودة' : '';
  return { conflict, text: conflict ? 'تحتاج مراجعة' : running ? 'قيد التنفيذ' : pending || (complete ? 'مكتملة' : '') };
}

export function stageHint(flow: StageProgress, title: string) {
  if (title === 'المذكرة النهائية' && flow.approvedAt)
    return 'تم اعتماد المذكرة في ' + new Date(flow.approvedAt).toLocaleDateString('ar-EG') + '. يمكنك تنزيلها أو فتحها للتعديل كمسودة.';
  return flow.isReadOnly ? 'نسخة محفوظة للقراءة فقط.' :
    guidance[title] ?? 'راجع النص وعدّل البيانات والصياغة قبل تنزيل النسخة النهائية.';
}
