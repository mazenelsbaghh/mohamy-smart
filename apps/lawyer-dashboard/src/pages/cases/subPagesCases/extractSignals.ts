export const normalizeDigits = (text:string) => text.replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
const months = 'يناير فبراير مارس ابريل مايو يونيو يوليو اغسطس سبتمبر اكتوبر نوفمبر ديسمبر'.split(' ');

function validDate(value:string) {
  const parts = value.replace(/أ/g,'ا').split(/[/.\s-]+/);
  if (parts[0].length === 4) parts.reverse();
  const day = Number(parts[0]);
  const month = Number(parts[1]) || months.indexOf(parts[1]) + 1;
  const year = Number(parts[2] ?? 2000);
  const date = new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month-1 && date.getUTCDate() === day;
}

export function documentSignals(text:string) {
  const normalized = normalizeDigits(text);
  const people = Array.from(normalized.matchAll(/(?:المدعي(?:ة)?(?: عليه(?:ا)?)?|الطرف (?:الأول|الاول|الثاني)|السيد(?:ة)?|المستأنف(?: ضده)?|الموكل|المعلن إليه|ضد)[ \t:/ـ-]+([ء-ي]+(?:[ \t]+[ء-ي]+){1,4})/gu),
    m => m[1].split(/\s(?:يوم|بتاريخ|في|المقيم|بصفته|رقم|صاحب|يحمل|ضد|حيث|والمقيم)\s/u)[0]);
  const matches = normalized.matchAll(/\b(?:\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})\b|\b\d{1,2}[ \t]+(?:يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر)(?:[ \t]+\d{4})?(?![ء-ي\d])/gu);
  const dates:string[] = [];
  const references:string[] = [];
  for (const match of matches) {
    const value = match[0];
    const prefix = normalized.slice(Math.max(0,match.index - 30),match.index);
    if (/(?:رقم|مرجع|القضية|الدعوى|الطعن|ملف|المحضر)\s*[:/-]?\s*$/u.test(prefix)) references.push(value);
    else if (validDate(value)) dates.push(value);
  }
  const numbers = normalized.match(/(?:رقم|القضية|الدعوى|الطعن|ملف|المحضر)\s*[:/]?\s*\d+(?:\s*لسنة\s*\d+)?|01[0125]\d{8}/gu) || [];
  return [['أطراف محتملة', people],['تواريخ',dates],['مراجع محتملة', references],['أرقام',numbers]].map(([label,items])=>({
    label:String(label), items:Array.from(new Set(items as string[])),
  })).filter(group=>group.items.length);
}
