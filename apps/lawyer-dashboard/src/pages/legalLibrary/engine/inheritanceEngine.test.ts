import { describe, expect, it } from'vitest';
import { calculateInheritance } from'./inheritanceEngine';
import { HEIR_CATEGORIES } from'./inheritanceData';
import type { EstateInput, HeirType, InheritanceOptions } from'./inheritanceTypes';

const ESTATE: EstateInput = { totalValue: 120000, debts: 0, bequests: 0 };
type Heirs = Partial<Record<HeirType, number>>;

const toInput = (heirs: Heirs) =>
 (Object.entries(heirs) as Array<[HeirType, number]>).map(([type, count]) => ({ type, count }));
const calculate = (heirs: Heirs, estate = ESTATE, options?: InheritanceOptions) =>
 calculateInheritance(estate, toInput(heirs), options);
const amounts = (result: ReturnType<typeof calculate>) =>
 Object.fromEntries(result.shares.map(share => [share.heirType, share.totalAmount]));

describe('calculateInheritance', () => {
 it('does not return remainder to the wife when a full sister is present', () => {
 const result = calculateInheritance(
 { totalValue: 100000, debts: 0, bequests: 0 },
 [
 { type:'WIFE', count: 1 },
 { type:'FULL_SISTER', count: 1 },
 ],
 );

 const wife = result.shares.find((share) => share.heirType ==='WIFE');
 const fullSister = result.shares.find((share) => share.heirType ==='FULL_SISTER');

 expect(wife?.fraction).toBe('1/4');
 expect(wife?.totalAmount).toBe(25000);
 expect(wife?.shareType).toBe('fard');
 expect(fullSister?.fraction).toBe('1/2');
 expect(fullSister?.totalAmount).toBe(75000);
 expect(fullSister?.shareType).toBe('fard_radd');
 expect(result.remainingEstate).toBe(0);
 });

 it('returns remainder to a spouse only when there is no other radd heir or residuary heir', () => {
 const result = calculateInheritance(
 { totalValue: 100000, debts: 0, bequests: 0 },
 [{ type:'WIFE', count: 1 }],
 );

 const wife = result.shares.find((share) => share.heirType ==='WIFE');

 expect(wife?.fraction).toBe('1/4');
 expect(wife?.totalAmount).toBe(100000);
 expect(wife?.shareType).toBe('fard_radd');
 expect(result.remainingEstate).toBe(0);
 });
});

// Every row: the heirs, then the exact and only shares of an estate of 120,000.
const CASES: Array<[string, Heirs, Heirs]> = [
 // العصبة بالغير، المادة 19
 ['أخ شقيق وأخت شقيقة', { FULL_BROTHER: 1, FULL_SISTER: 1 }, { FULL_BROTHER: 80000, FULL_SISTER: 40000 }],
 ['أخوان وثلاث أخوات أشقاء', { FULL_BROTHER: 2, FULL_SISTER: 3 }, { FULL_BROTHER: 68571.43, FULL_SISTER: 51428.57 }],
 ['ابن وبنت', { SON: 1, DAUGHTER: 1 }, { SON: 80000, DAUGHTER: 40000 }],
 ['ابن ابن وبنت ابن دون ابن', { SON_OF_SON: 1, DAUGHTER_OF_SON: 1 }, { SON_OF_SON: 80000, DAUGHTER_OF_SON: 40000 }],
 ['أخ وأخت لأب', { PATERNAL_HALF_BROTHER: 1, PATERNAL_HALF_SISTER: 1 }, { PATERNAL_HALF_BROTHER: 80000, PATERNAL_HALF_SISTER: 40000 }],
 ['بنتان وابن ابن وبنت ابن', { DAUGHTER: 2, SON_OF_SON: 1, DAUGHTER_OF_SON: 1 }, { DAUGHTER: 80000, SON_OF_SON: 26666.67, DAUGHTER_OF_SON: 13333.33 }],
 // الأم، المادة 14
 ['العمرية: زوج وأم وأب', { HUSBAND: 1, MOTHER: 1, FATHER: 1 }, { HUSBAND: 60000, MOTHER: 20000, FATHER: 40000 }],
 ['العمرية: زوجة وأم وأب', { WIFE: 1, MOTHER: 1, FATHER: 1 }, { WIFE: 30000, MOTHER: 30000, FATHER: 60000 }],
 ['زوج وأم وجد: الثلث كاملًا', { HUSBAND: 1, MOTHER: 1, GRANDFATHER_PATERNAL: 1 }, { HUSBAND: 60000, MOTHER: 40000, GRANDFATHER_PATERNAL: 20000 }],
 ['أب وأم وأخوان محجوبان', { FATHER: 1, MOTHER: 1, FULL_BROTHER: 2 }, { MOTHER: 20000, FATHER: 100000 }],
 ['أب وأم وأخ واحد', { FATHER: 1, MOTHER: 1, FULL_BROTHER: 1 }, { MOTHER: 40000, FATHER: 80000 }],
 ['زوج وأب وأم وأخوان لأم', { HUSBAND: 1, FATHER: 1, MOTHER: 1, MATERNAL_HALF_BROTHER: 2 }, { HUSBAND: 60000, MOTHER: 20000, FATHER: 40000 }],
 // الأخوات، المواد 13 و20 و29
 ['شقيقة وأخت لأب وعم', { FULL_SISTER: 1, PATERNAL_HALF_SISTER: 1, UNCLE_PATERNAL: 1 }, { FULL_SISTER: 60000, PATERNAL_HALF_SISTER: 20000, UNCLE_PATERNAL: 40000 }],
 ['شقيقتان وأخت لأب وعم', { FULL_SISTER: 2, PATERNAL_HALF_SISTER: 1, UNCLE_PATERNAL: 1 }, { FULL_SISTER: 80000, UNCLE_PATERNAL: 40000 }],
 ['شقيقتان وأخ وأخت لأب', { FULL_SISTER: 2, PATERNAL_HALF_BROTHER: 1, PATERNAL_HALF_SISTER: 1 }, { FULL_SISTER: 80000, PATERNAL_HALF_BROTHER: 26666.67, PATERNAL_HALF_SISTER: 13333.33 }],
 ['شقيقة عصبة مع البنت', { DAUGHTER: 1, FULL_SISTER: 1 }, { DAUGHTER: 60000, FULL_SISTER: 60000 }],
 ['شقيقة مع بنت وبنت ابن تحجب الأخ لأب والعم', { DAUGHTER: 1, DAUGHTER_OF_SON: 1, FULL_SISTER: 1, PATERNAL_HALF_BROTHER: 1, UNCLE_PATERNAL: 1 }, { DAUGHTER: 60000, DAUGHTER_OF_SON: 20000, FULL_SISTER: 40000 }],
 ['أخت لأب عصبة مع البنت تحجب ابن الأخ', { DAUGHTER: 1, PATERNAL_HALF_SISTER: 1, NEPHEW_PATERNAL: 1 }, { DAUGHTER: 60000, PATERNAL_HALF_SISTER: 60000 }],
 // أولاد الأم، المادتان 10 و26
 ['أخ لأم وعم', { MATERNAL_HALF_BROTHER: 1, UNCLE_PATERNAL: 1 }, { MATERNAL_HALF_BROTHER: 20000, UNCLE_PATERNAL: 100000 }],
 ['أخ وأخت لأم بالتساوي', { MATERNAL_HALF_BROTHER: 1, MATERNAL_HALF_SISTER: 1, UNCLE_PATERNAL: 1 }, { MATERNAL_HALF_BROTHER: 20000, MATERNAL_HALF_SISTER: 20000, UNCLE_PATERNAL: 80000 }],
 ['البنت تحجب الأخ لأم', { DAUGHTER: 1, MATERNAL_HALF_BROTHER: 1, UNCLE_PATERNAL: 1 }, { DAUGHTER: 60000, UNCLE_PATERNAL: 60000 }],
 ['المشتركة', { HUSBAND: 1, MOTHER: 1, MATERNAL_HALF_BROTHER: 2, FULL_BROTHER: 1 }, { HUSBAND: 60000, MOTHER: 20000, MATERNAL_HALF_BROTHER: 26666.67, FULL_BROTHER: 13333.33 }],
 ['لا تشريك للأخ لأب', { HUSBAND: 1, MOTHER: 1, MATERNAL_HALF_BROTHER: 2, PATERNAL_HALF_BROTHER: 1 }, { HUSBAND: 60000, MOTHER: 20000, MATERNAL_HALF_BROTHER: 40000 }],
 // الجدات، المادتان 14 و25
 ['جدتان وابن', { GRANDMOTHER_PATERNAL: 1, GRANDMOTHER_MATERNAL: 1, SON: 1 }, { GRANDMOTHER_PATERNAL: 10000, GRANDMOTHER_MATERNAL: 10000, SON: 100000 }],
 ['الأب يحجب الجدة لأب', { FATHER: 1, GRANDMOTHER_PATERNAL: 1 }, { FATHER: 120000 }],
 ['الأب لا يحجب الجدة لأم', { FATHER: 1, GRANDMOTHER_PATERNAL: 1, GRANDMOTHER_MATERNAL: 1 }, { GRANDMOTHER_MATERNAL: 20000, FATHER: 100000 }],
 ['الأم تحجب الجدتين', { MOTHER: 1, GRANDMOTHER_PATERNAL: 1, GRANDMOTHER_MATERNAL: 1, SON: 1 }, { MOTHER: 20000, SON: 100000 }],
 // الأب والعصبات، المواد 17 و21
 ['بنت وأب', { DAUGHTER: 1, FATHER: 1 }, { DAUGHTER: 60000, FATHER: 60000 }],
 ['ابن الأخ مقدم على العم', { NEPHEW_PATERNAL: 1, UNCLE_PATERNAL: 1 }, { NEPHEW_PATERNAL: 120000 }],
 ['الأخ لأب مقدم على ابن الأخ', { PATERNAL_HALF_BROTHER: 1, NEPHEW_PATERNAL: 1 }, { PATERNAL_HALF_BROTHER: 120000 }],
 // الجد مع الإخوة، المادة 22
 ['جد وأخ شقيق', { GRANDFATHER_PATERNAL: 1, FULL_BROTHER: 1 }, { GRANDFATHER_PATERNAL: 60000, FULL_BROTHER: 60000 }],
 ['جد وأخ وأخت شقيقان', { GRANDFATHER_PATERNAL: 1, FULL_BROTHER: 1, FULL_SISTER: 1 }, { GRANDFATHER_PATERNAL: 48000, FULL_BROTHER: 48000, FULL_SISTER: 24000 }],
 ['جد وستة إخوة: لا يقل عن السدس', { GRANDFATHER_PATERNAL: 1, FULL_BROTHER: 6 }, { GRANDFATHER_PATERNAL: 20000, FULL_BROTHER: 100000 }],
 ['جد وأخ شقيق وأخ لأب محجوب', { GRANDFATHER_PATERNAL: 1, FULL_BROTHER: 1, PATERNAL_HALF_BROTHER: 1 }, { GRANDFATHER_PATERNAL: 60000, FULL_BROTHER: 60000 }],
 ['جد وأخ لأب', { GRANDFATHER_PATERNAL: 1, PATERNAL_HALF_BROTHER: 1 }, { GRANDFATHER_PATERNAL: 60000, PATERNAL_HALF_BROTHER: 60000 }],
 ['جد وأختان شقيقتان', { GRANDFATHER_PATERNAL: 1, FULL_SISTER: 2 }, { FULL_SISTER: 80000, GRANDFATHER_PATERNAL: 40000 }],
 ['جد وشقيقة وأخت لأب', { GRANDFATHER_PATERNAL: 1, FULL_SISTER: 1, PATERNAL_HALF_SISTER: 1 }, { FULL_SISTER: 60000, PATERNAL_HALF_SISTER: 20000, GRANDFATHER_PATERNAL: 40000 }],
 ['جد وبنت وشقيقة', { GRANDFATHER_PATERNAL: 1, DAUGHTER: 1, FULL_SISTER: 1 }, { DAUGHTER: 60000, GRANDFATHER_PATERNAL: 40000, FULL_SISTER: 20000 }],
 ['جد وبنتان وأخ شقيق', { GRANDFATHER_PATERNAL: 1, DAUGHTER: 2, FULL_BROTHER: 1 }, { DAUGHTER: 80000, GRANDFATHER_PATERNAL: 20000, FULL_BROTHER: 20000 }],
 ['جد وزوج وأم وشقيقة: السدس مع العول', { GRANDFATHER_PATERNAL: 1, HUSBAND: 1, MOTHER: 1, FULL_SISTER: 1 }, { HUSBAND: 40000, MOTHER: 26666.67, FULL_SISTER: 40000, GRANDFATHER_PATERNAL: 13333.33 }],
 ['الجد يحجب الأخ لأم والعم وابن الأخ', { GRANDFATHER_PATERNAL: 1, MATERNAL_HALF_BROTHER: 1, UNCLE_PATERNAL: 1, NEPHEW_PATERNAL: 1 }, { GRANDFATHER_PATERNAL: 120000 }],
 // العول، المادة 15
 ['زوج وشقيقتان', { HUSBAND: 1, FULL_SISTER: 2 }, { HUSBAND: 51428.57, FULL_SISTER: 68571.43 }],
 ['المنبرية: زوجة وبنتان وأب وأم', { WIFE: 1, DAUGHTER: 2, FATHER: 1, MOTHER: 1 }, { WIFE: 13333.33, DAUGHTER: 71111.11, FATHER: 17777.78, MOTHER: 17777.78 }],
 // الرد، المادة 30
 ['أم وأخ لأم', { MOTHER: 1, MATERNAL_HALF_BROTHER: 1 }, { MOTHER: 80000, MATERNAL_HALF_BROTHER: 40000 }],
 ['زوج وبنت', { HUSBAND: 1, DAUGHTER: 1 }, { HUSBAND: 30000, DAUGHTER: 90000 }],
 ['زوج وبنت وأم', { HUSBAND: 1, DAUGHTER: 1, MOTHER: 1 }, { HUSBAND: 30000, DAUGHTER: 67500, MOTHER: 22500 }],
 // ذوو الأرحام، المادتان 30 و31
 ['زوج وابن بنت', { HUSBAND: 1, SON_OF_DAUGHTER: 1 }, { HUSBAND: 60000, SON_OF_DAUGHTER: 60000 }],
 ['ابن بنت وبنت بنت', { SON_OF_DAUGHTER: 1, DAUGHTER_OF_DAUGHTER: 1 }, { SON_OF_DAUGHTER: 80000, DAUGHTER_OF_DAUGHTER: 40000 }],
 // الوصية الواجبة، المادة 76 من قانون الوصية
 ['ابن وابن ابن متوفى: حد الثلث', { SON: 1, SON_OF_SON: 1 }, { SON_OF_SON: 40000, SON: 80000 }],
 ['ثلاثة أبناء وأولاد ابن متوفى', { SON: 3, SON_OF_SON: 1, DAUGHTER_OF_SON: 1 }, { SON_OF_SON: 20000, DAUGHTER_OF_SON: 10000, SON: 90000 }],
 ['بنتان وبنت ابن محجوبة وعم', { DAUGHTER: 2, DAUGHTER_OF_SON: 1, UNCLE_PATERNAL: 1 }, { DAUGHTER_OF_SON: 40000, DAUGHTER: 53333.33, UNCLE_PATERNAL: 26666.67 }],
 ['بنت وبنت ابن وارثة بالسدس: لا وصية', { DAUGHTER: 1, DAUGHTER_OF_SON: 1, UNCLE_PATERNAL: 1 }, { DAUGHTER: 60000, DAUGHTER_OF_SON: 20000, UNCLE_PATERNAL: 40000 }],
 ['ابنان وابن بنت متوفاة', { SON: 2, SON_OF_DAUGHTER: 1 }, { SON_OF_DAUGHTER: 24000, SON: 96000 }],
 ['ابن مع فرع ابن وفرع بنت: الثلث بنسبة الأصلين', { SON: 1, SON_OF_SON: 1, SON_OF_DAUGHTER: 1 }, { SON_OF_SON: 26666.67, SON_OF_DAUGHTER: 13333.33, SON: 80000 }],
 // مثال دار الإفتاء، فتوى 12421: الفروض استغرقت التركة فلابن الابن وصية 5/24
 ['فتوى 12421', { DAUGHTER: 2, FATHER: 1, MOTHER: 1, HUSBAND: 1, SON_OF_SON: 1 }, { SON_OF_SON: 25000, DAUGHTER: 50666.67, FATHER: 12666.67, MOTHER: 12666.66, HUSBAND: 19000 }],
];

describe('أنصبة قانون المواريث في تركة 120000', () => {
 it.each(CASES)('%s', (_name, heirs, expected) => {
 const result = calculate(heirs);
 expect(result.status).toBe('ok');
 expect(result.remainingEstate).toBe(0);
 const actual = amounts(result);
 expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
 for (const [type, amount] of Object.entries(expected)) {
 expect(Math.abs(actual[type] - amount), type).toBeLessThan(0.011);
 }
 });
});

describe('حدود الحساب', () => {
 it('leaves a labelled remainder when distant kindred exist beside a spouse', () => {
 const result = calculate({ WIFE: 1 }, ESTATE, { hasDistantKindred: true });
 expect(amounts(result)).toEqual({ WIFE: 30000 });
 expect(result.remainingEstate).toBe(90000);
 expect(result.remainderReason).toContain('ذوي الأرحام');
 });

 it('ignores distant kindred when a blood relative takes the return', () => {
 expect(amounts(calculate({ WIFE: 1, MOTHER: 1 }, ESTATE, { hasDistantKindred: true }))).toEqual({ WIFE: 30000, MOTHER: 90000 });
 });

 it.each<[string, Heirs, InheritanceOptions]>([
 ['grandfather, full sister and paternal brother', { GRANDFATHER_PATERNAL: 1, FULL_SISTER: 1, PATERNAL_HALF_BROTHER: 1 }, {}],
 ['grandchildren of several dead sons', { SON: 1, SON_OF_SON: 2 }, { multipleSonBranches: true }],
 ['grandchildren of several dead daughters', { SON: 1, SON_OF_DAUGHTER: 2 }, { multipleDaughterBranches: true }],
 ['a husband and a wife together', { HUSBAND: 1, WIFE: 1 }, {}],
 ['five wives', { WIFE: 5, SON: 1 }, {}],
 ])('asks for a specialist: %s', (_name, heirs, options) => {
 const result = calculate(heirs, ESTATE, options);
 expect(result.status).toBe('needs_review');
 expect(result.shares).toEqual([]);
 expect(result.reviewReasons.length).toBeGreaterThan(0);
 expect(result.remainingEstate).toBe(120000);
 });

 it('does not need branches when the grandchildren inherit themselves', () => {
 expect(calculate({ SON_OF_SON: 2 }, ESTATE, { multipleSonBranches: true }).status).toBe('ok');
 });

 it('takes debts first, then the obligatory bequest, then the optional one within the third', () => {
 const result = calculate({ SON: 3, SON_OF_SON: 1 }, { totalValue: 150000, debts: 30000, bequests: 20000 });
 expect(amounts(result)).toEqual({ SON_OF_SON: 30000, SON: 80000 });
 expect(result.bequestAmount).toBe(10000);
 });

 it('reports an estate consumed by its debts', () => {
 const result = calculate({ SON: 1 }, { totalValue: 1000, debts: 5000, bequests: 0 });
 expect(result.totalDistributed).toBe(0);
 expect(result.warnings.join()).toContain('الديون تستغرق التركة');
 });

 it('merges repeated rows and ignores invalid counts', () => {
 const result = calculateInheritance(ESTATE, [
 { type:'SON', count: 1 }, { type:'SON', count: 1 }, { type:'DAUGHTER', count: 0 }, { type:'MOTHER', count: Number.NaN },
 ]);
 expect(result.shares).toHaveLength(1);
 expect(result.shares[0]).toMatchObject({ count: 2, totalAmount: 120000, perPersonAmount: 60000 });
 });

 it('returns no shares without an estate or heirs', () => {
 expect(calculate({ SON: 1 }, { totalValue: 0, debts: 0, bequests: 0 }).shares).toEqual([]);
 expect(calculate({}).shares).toEqual([]);
 });
});

describe('ثوابت التوزيع على مسائل عشوائية', () => {
 // Mulberry32: a fixed seed keeps failures reproducible.
 const random = (seed: number) => () => {
 seed = (seed + 0x6d2b79f5) | 0;
 let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
 t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
 return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
 };

 it('distributes every piastre, never goes negative and keeps the legal order', () => {
 const next = random(771943);
 let reviewed = 0;
 let shared = 0;
 for (let round = 0; round < 20000; round += 1) {
 const heirs: Heirs = {};
 const density = 0.1 + next() * 0.4;
 for (const { type, maxCount } of HEIR_CATEGORIES) {
 if (next() < density) heirs[type] = 1 + Math.floor(next() * Math.min(maxCount ?? 6, 6));
 }
 if (heirs.HUSBAND) delete heirs.WIFE;
 if (Object.keys(heirs).length === 0) continue;
 const estate = {
 totalValue: Math.round(next() * 1e8) / 100 + 1,
 debts: next() < 0.3 ? Math.round(next() * 1e6) / 100 : 0,
 bequests: next() < 0.3 ? Math.round(next() * 1e7) / 100 : 0,
 };
 const options = { hasDistantKindred: next() < 0.3 };
 const result = calculate(heirs, estate, options);
 const context = JSON.stringify({ heirs, estate, options });

 if (result.status ==='needs_review') {
 reviewed += 1;
 expect(result.reviewReasons.length, context).toBeGreaterThan(0);
 continue;
 }
 shared += 1;

 const piastres = (value: number) => Math.round(value * 100);
 const net = Math.max(0, piastres(estate.totalValue) - piastres(estate.debts));
 const sum = result.shares.reduce((total, share) => total + piastres(share.totalAmount), 0);
 expect(sum + piastres(result.remainingEstate) + piastres(result.bequestAmount), context).toBe(net);
 expect(piastres(result.totalDistributed), context).toBe(sum);
 expect(result.shares.every(share => share.totalAmount >= 0), context).toBe(true);
 expect(new Set(result.shares.map(share => share.heirType)).size, context).toBe(result.shares.length);
 if (result.remainingEstate > 0) {
 expect(result.remainderReason, context).toBeTruthy();
 expect(options.hasDistantKindred, context).toBe(true);
 }

 const bequests = result.shares.filter(share => share.shareType ==='wasiyya_wajiba')
 .reduce((total, share) => total + piastres(share.totalAmount), piastres(result.bequestAmount));
 expect(bequests, context).toBeLessThanOrEqual(Math.floor(net / 3));

 if (net < 100000) continue;
 const share = (type: HeirType) => result.shares.find(item => item.heirType === type);
 // Parents, children and spouses are never excluded.
 for (const type of ['HUSBAND','WIFE','SON','DAUGHTER','FATHER','MOTHER'] as const) {
 if (heirs[type]) expect(share(type)?.totalAmount, `${type} ${context}`).toBeGreaterThan(0);
 }
 // The grandfather keeps his sixth unless the shares are reduced proportionally.
 if (heirs.GRANDFATHER_PATERNAL && !heirs.FATHER && !result.isOversubscribed) {
 const inherited = net - bequests;
 expect(piastres(share('GRANDFATHER_PATERNAL')!.totalAmount), context).toBeGreaterThanOrEqual(Math.floor(inherited / 6));
 }
 for (const [male, female] of [['SON','DAUGHTER'], ['SON_OF_SON','DAUGHTER_OF_SON'], ['PATERNAL_HALF_BROTHER','PATERNAL_HALF_SISTER']] as const) {
 const [first, second] = [share(male), share(female)];
 if (first && second && second.shareType !=='fard') {
 expect(Math.abs(first.perPersonAmount - 2 * second.perPersonAmount), context).toBeLessThan(0.05);
 }
 }
 }
 expect(shared).toBeGreaterThan(15000);
 expect(reviewed).toBeGreaterThan(0);
 }, 60_000); // 20,000 estates take longer than the default five seconds on a slow machine.
});
