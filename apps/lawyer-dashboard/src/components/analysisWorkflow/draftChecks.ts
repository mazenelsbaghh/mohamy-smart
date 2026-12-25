export function draftWarnings(text: string) {
  const plain = text.replace(/<[^>]*>/g, ' ').replace(/[\u064B-\u065F]/g, '').replace(/\s+/g, ' ');
  const warnings: string[] = [];
  if (/\{\{[^}]+\}\}|وصف أولي|لم يحدد في الملف|غير (?:محدد|متوفر) في الملف|YYYY-MM-DD/i.test(plain))
    warnings.push('النص فيه بيانات غير مكتملة. ابحث عن الحقول الناقصة وأكملها أو احذفها.');
  if (/(?:موطن|إقامة|مقر).{0,60}خارج (?:نطاق|دائرة)|عدم (?:ال)?اختصاص.{0,35}محلي/.test(plain))
    warnings.push('راجع مستند العنوان قبل الاعتماد على الدفع بعدم الاختصاص المحلي.');
  if (/(?:السيد|السيدة)\s*[/،:]?\s*شركة|شركة.{0,60}رقم قومي/.test(plain))
    warnings.push('راجع صفة الشركة وبيانات ممثلها.');
  return warnings;
}
