import { isObject, isString } from '@mohamy/shared-utils';

export function rulingResultText(field: unknown): string {
  return isString(field) ? field.trim() : '';
}

export function rulingResultLines(field: unknown): string[] {
  return Array.isArray(field) ? field.map(rulingResultText).filter(Boolean) : [];
}

export function readRulingDefects(rawDefects: unknown) {
  const defects = Array.isArray(rawDefects) ? rawDefects : [];
  const findings = defects.flatMap((defect: unknown) => {
    const description = rulingResultText(isObject(defect) ? defect.description : defect);
    const severity = isObject(defect) ? rulingResultText(defect.severity) : '';
    return description ? [{ description, severity }] : [];
  });
  const hasEvaluation = findings.length > 0 || (Array.isArray(rawDefects) && defects.length === 0);
  return {
    findings,
    hasEvaluation,
    emptyText: hasEvaluation ? 'لم تسرد النتيجة عيوبًا في الحكم.' : 'لم يرد تقييم لعيوب الحكم في نتيجة التحليل.',
  };
}

export function readRulingAppealResult(output: unknown) {
  const report = isObject(output) ? output : {};
  const viability = typeof report.isAppealViable === 'boolean' ? report.isAppealViable : undefined;
  const strength = report.appealStrength;
  const assessment = viability === undefined ? 'لم يرد تقييم لجدوى الطعن في نتيجة التحليل.'
    : viability ? 'التحليل رجّح جدوى الطعن' : 'التحليل لم يرجّح جدوى الطعن';
  return {
    viability,
    assessment,
    strength: typeof strength === 'number' && Number.isFinite(strength) ? `${strength}%` : rulingResultText(strength),
    grounds: rulingResultLines(report.recommendedGrounds),
    conclusion: rulingResultText(report.conclusion),
  };
}
