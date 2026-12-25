// Chargeable generation calls. Manual confirmation and local assembly have no cost.
export const paths = {
  'defense-memo': ['مذكرة الدفاع', [1, 2, 4, 5]],
  'preparing-statement-of-claims': ['صحيفة الدعوى', [1, 2, 3, 5, 6]],
  'appeal-brief': ['صحيفة الاستئناف', [1, 2, 3, 4, 5, 6]],
  'admin-complaint': ['الشكوى الإدارية', [1, 2, 3, 4, 5]],
  'ruling-analysis': ['تحليل الحكم', [1, 2, 3, 4]],
  'legal-warning': ['الإنذار الرسمي', [1, 2, 3]],
  'exec-request': ['الطلب التنفيذي', [1, 2, 3]],
} as const;
export type Route = keyof typeof paths;
export type Progress = { outputs?: object; pendingDefenses?: number; reviewed?: boolean };

export function estimate(route: Route, count: number, { outputs = {}, pendingDefenses, reviewed }: Progress = {}) {
  const done = (step: number) => Boolean((outputs as Record<number, unknown>)[step]);
  const memo = route === 'defense-memo';
  const draft = done(route === 'preparing-statement-of-claims' ? 7 : memo ? 5 : paths[route][1].length);
  const generation = draft ? 0 : paths[route][1].filter(step => !done(step)).length;
  const defenses = memo && !draft ? pendingDefenses ?? count : 0;
  const review = reviewed || draft ? 0 : 1;
  return { generation, defenses, review, total: generation + defenses + review };
}

// Old editors saved calculated usage quotas alongside manually written benefits.
export function benefits(features: string | string[] | undefined | null) {
  const rows = Array.isArray(features) ? features : (features ?? '').split(/[,،\n]/);
  return [...new Set(rows.map(s => s.trim()).filter(s => s &&
    !/^[\d٠-٩]+\s+.+\(.*(?:نقط|نقاط).*لكل مرة\)$/.test(s)))];
}
