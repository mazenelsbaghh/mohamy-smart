const fieldLabels: Record<string, string> = {
  analysis: 'التحليل',
  appealnumber: 'رقم الطعن',
  appealstrength: 'قوة الطعن',
  applicationnotes: 'كيفية التطبيق',
  articlenumber: 'رقم المادة',
  articletext: 'نص المادة',
  basisfromcase: 'السند من أوراق القضية',
  casemaintype: 'نوع الدعوى',
  casenumber: 'رقم القضية',
  casesubtype: 'نوع الدعوى الفرعي',
  casetype: 'نوع القضية',
  cassationprecedentsfull: 'الأحكام القضائية',
  cassationprecedentsunavailablereason: 'سبب عدم توافر أحكام قضائية',
  cassationrulings: 'الأحكام القضائية',
  chargedescription: 'وصف البند',
  charges: 'بنود الحكم',
  complainttype: 'نوع الشكوى',
  conclusion: 'الخلاصة',
  counterargumentsandresponse: 'الرد على الحجج المقابلة',
  court: 'المحكمة',
  courtinformation: 'بيانات المحكمة',
  courtname: 'المحكمة',
  courttype: 'جهة الاختصاص',
  defendantspositions: 'مواقف الخصوم',
  defendantname: 'اسم الخصم',
  defensesevidentiary: 'الدفوع المتعلقة بالإثبات',
  defensesformal: 'الدفوع الشكلية',
  defensessubstantive: 'الدفوع الموضوعية',
  defensetitle: 'عنوان الدفع',
  defects: 'العيوب',
  description: 'الوصف',
  doesnotprove: 'ما لا يثبته الدليل',
  elementsreliedupon: 'العناصر المستند إليها',
  elementslackingproof: 'العناصر التي تحتاج إلى دليل',
  evidencemap: 'الأدلة',
  executiongrounds: 'مبررات التنفيذ',
  factsnarrative: 'سرد الوقائع',
  factssummary: 'ملخص الوقائع',
  factualbasis: 'الأساس الواقعي',
  finalprayers: 'الطلبات الختامية',
  fulltext: 'النص الكامل',
  grounds: 'أوجه الطعن',
  introduction: 'المقدمة',
  isappealviable: 'إمكانية الطعن',
  isapproved: 'اعتماد النسخة',
  isurgentorsummary: 'الصفة المستعجلة',
  judgmentdata: 'بيانات الحكم',
  judicialyear: 'السنة القضائية',
  justificationsummary: 'أسباب التصنيف',
  keyarguments: 'أهم الأسانيد',
  keyfacts: 'أهم الوقائع',
  keyfindings: 'أهم النتائج',
  keypoints: 'أهم النقاط',
  lawname: 'اسم القانون',
  laws: 'القوانين',
  legalandtechnicalreviewpoints: 'نقاط المراجعة القانونية والفنية',
  legalapplication: 'التطبيق القانوني',
  legalbasis: 'الأساس القانوني',
  legalcapacity: 'الصفة القانونية',
  legaleffectofacceptance: 'الأثر القانوني للقبول',
  legalfactssummary: 'ملخص الوقائع',
  legalflaws: 'العيوب القانونية',
  legalref: 'السند القانوني',
  legalreference: 'السند القانوني',
  legaltexts: 'النصوص القانونية',
  legaltextsfull: 'النصوص القانونية الكاملة',
  legaltextsunavailablereason: 'سبب عدم توافر النصوص',
  limitations: 'حدود الدليل',
  linkingtextstofacts: 'ربط النصوص بالوقائع',
  name: 'الاسم',
  nationalid: 'الرقم القومي',
  address: 'العنوان',
  obligationdetails: 'تفاصيل الالتزام',
  opposingpartiespositions: 'مواقف الخصوم',
  parties: 'أطراف الخصومة',
  partyname: 'الاسم',
  positionsummary: 'ملخص الموقف',
  potentiallegalcharacterization: 'التكييف القانوني المحتمل',
  precedents: 'السوابق القضائية',
  principalrequests: 'الطلبات الأصلية',
  proceduralnature: 'الطبيعة الإجرائية',
  proceduralrequests: 'الطلبات الإجرائية',
  pronouncementexact: 'منطوق الحكم',
  proves: 'ما يثبته الدليل',
  reasoningpoints: 'أسباب الحكم',
  recommendedaction: 'الإجراء المقترح',
  recommendedgrounds: 'أوجه الطعن المقترحة',
  relationshiptoclient: 'الصلة بالموكل',
  requestbody: 'نص الطلب',
  requestlevel: 'درجة الطلب',
  requestnumber: 'رقم الطلب',
  requests: 'الطلبات',
  requesttext: 'نص الطلب',
  requesttype: 'نوع الطلب',
  role: 'الدور',
  rulingtext: 'نص الحكم',
  scope: 'نطاق الدفع',
  sessiondate: 'تاريخ الجلسة',
  severity: 'درجة الأهمية',
  source: 'المصدر',
  strength: 'القوة',
  strengthsandrisks: 'نقاط القوة والمخاطر',
  subjectfulltext: 'نص الموضوع',
  subjecttitle: 'عنوان الموضوع',
  subsidiaryrequests: 'الطلبات الاحتياطية',
  substantiverequests: 'الطلبات الموضوعية',
  targetauthority: 'الجهة المختصة',
  type: 'النوع',
  urgencylevel: 'درجة الاستعجال',
  urgentrequests: 'الطلبات المستعجلة',
  verdict: 'منطوق الحكم',
  verdictpoints: 'أهم نقاط الحكم',
  verdictsummary: 'ملخص الحكم',
  violations: 'المخالفات',
  warningbody: 'متن الإنذار',
  warningtype: 'نوع الإنذار',
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const documentFields = new Set(['documenttext', 'fullappealtext', 'memohtml', 'drafthtml']);
const normalizeField = (key: string) => key.toLowerCase().replaceAll('_', '');

export function getSnapshotDraft(output: unknown) {
  if (typeof output === 'string') return output.trim() ? { html: output, otherDetails: null } : null;
  if (!isRecord(output)) return null;

  const document = Object.entries(output).find(([key, value]) =>
    documentFields.has(normalizeField(key)) && typeof value === 'string' && value.trim());
  if (!document || typeof document[1] !== 'string') return null;

  const details = Object.fromEntries(Object.entries(output).filter(([key]) => !documentFields.has(normalizeField(key))));
  return { html: document[1], otherDetails: readableFields(details).length ? details : null };
}

export const defenseStrengthLabels = new Map([['Strong', 'قوي'], ['Medium', 'متوسط'], ['Weak', 'ضعيف']]);

export function readableFields(output: Record<string, unknown>) {
  return Object.entries(output).flatMap(([key, value]) => {
    const normalized = normalizeField(key);
    if (value == null || value === '' || normalized === 'id' || normalized === 'caseid' ||
        normalized === 'approvedat' || normalized === 'islocal' || key.startsWith('__job:')) return [];
    if (Array.isArray(value) && value.length === 0) return [];
    if (isRecord(value) && Object.keys(value).length === 0) return [];
    const isDocument = documentFields.has(normalized);
    const fallback = key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
    const label = isDocument || /^[0-9a-f-]{36}$/i.test(key) ? '' :
      Object.hasOwn(fieldLabels, normalized) ? fieldLabels[normalized] : fallback;
    const strength = normalized === 'strength' && typeof value === 'string'
      ? defenseStrengthLabels.get(value)
      : undefined;
    return [{ key, label, value: strength ?? value, isDocument }];
  });
}
