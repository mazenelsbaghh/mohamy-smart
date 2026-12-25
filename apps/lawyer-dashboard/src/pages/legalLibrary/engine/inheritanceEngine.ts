/**
 * Egyptian inheritance shares: Law 77/1943 (articles are cited per share) and the
 * obligatory bequest of Law 71/1946, arts 76-79. All arithmetic is on exact
 * fractions, so the shares always add up to the distributable estate.
 */
import type { EstateInput, HeirInput, HeirShare, HeirType, InheritanceOptions, InheritanceResult } from './inheritanceTypes';
import { HEIR_CATEGORIES, getHeirLabel } from './inheritanceData';

interface Fraction { n: bigint; d: bigint }

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
const frac = (n: number | bigint, d: number | bigint = 1): Fraction => {
  const top = BigInt(n);
  const bottom = BigInt(d);
  const divisor = gcd(top < 0n ? -top : top, bottom) || 1n;
  return { n: top / divisor, d: bottom / divisor };
};
const add = (a: Fraction, b: Fraction) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Fraction, b: Fraction) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Fraction, b: Fraction) => frac(a.n * b.n, a.d * b.d);
const div = (a: Fraction, b: Fraction) => frac(a.n * b.d, a.d * b.n);
const less = (a: Fraction, b: Fraction) => a.n * b.d < b.n * a.d;
const toNumber = (a: Fraction) => Number(a.n) / Number(a.d);
const ZERO = frac(0);
const ONE = frac(1);
const HALF = frac(1, 2);
const THIRD = frac(1, 3);
const QUARTER = frac(1, 4);
const SIXTH = frac(1, 6);
const TWO_THIRDS = frac(2, 3);

const article = (number: string) => `المادة ${number} من قانون المواريث 77 لسنة 1943`;

type Counts = Partial<Record<HeirType, number>>;

interface Portion {
  type: HeirType;
  value: Fraction;
  shareType: HeirShare['shareType'];
  label: string | null;
  basis: string;
}

interface Distribution {
  portions: Portion[];
  remainder: Fraction;
  remainderReason: string | null;
  awlTotal: Fraction | null;
  notes: string[];
  reviewReasons: string[];
}

/** Members of a residuary group, each with the weight of one person in it. */
type Group = { members: Array<{ type: HeirType; weight: number }>; basis: string };

function distribute(counts: Counts, options: InheritanceOptions): Distribution {
  const count = (type: HeirType) => counts[type] ?? 0;
  const has = (type: HeirType) => count(type) > 0;
  const notes: string[] = [];
  const reviewReasons: string[] = [];
  const portions: Portion[] = [];

  const maleDescendant = has('SON') || has('SON_OF_SON');
  const femaleDescendant = has('DAUGHTER') || has('DAUGHTER_OF_SON');
  const descendant = maleDescendant || femaleDescendant;
  const father = has('FATHER');
  const grandfather = has('GRANDFATHER_PATERNAL') && !father;
  const siblingsInherit = !maleDescendant && !father;

  const fixed = (type: HeirType, value: Fraction, label: string, basis: string) => {
    portions.push({ type, value, label, basis, shareType: 'fard' });
  };
  const fixedTotal = () => portions.reduce((sum, portion) => add(sum, portion.value), ZERO);

  // Spouses (art 11)
  if (has('HUSBAND')) {
    fixed('HUSBAND', descendant ? QUARTER : HALF, descendant ? '1/4' : '1/2',
      `${descendant ? 'الربع لوجود الفرع الوارث' : 'النصف لعدم وجود الفرع الوارث'} — ${article('11')}`);
  }
  if (has('WIFE')) {
    fixed('WIFE', descendant ? frac(1, 8) : QUARTER, descendant ? '1/8' : '1/4',
      `${descendant ? 'الثمن لوجود الفرع الوارث' : 'الربع لعدم وجود الفرع الوارث'} — ${article('11')}`);
  }

  // Mother (art 14). Excluded siblings still reduce her share (art 23).
  const siblingCount = count('FULL_BROTHER') + count('FULL_SISTER') + count('PATERNAL_HALF_BROTHER')
    + count('PATERNAL_HALF_SISTER') + count('MATERNAL_HALF_BROTHER') + count('MATERNAL_HALF_SISTER');
  if (has('MOTHER')) {
    if (descendant) {
      fixed('MOTHER', SIXTH, '1/6', `السدس لوجود الفرع الوارث — ${article('14')}`);
    } else if (siblingCount >= 2) {
      fixed('MOTHER', SIXTH, '1/6', `السدس لوجود اثنين فأكثر من الإخوة والأخوات ولو كانوا محجوبين — ${article('14 والمادة 23')}`);
    } else if (father && (has('HUSBAND') || has('WIFE'))) {
      fixed('MOTHER', mul(THIRD, sub(ONE, fixedTotal())), 'ثلث الباقي', `ثلث الباقي بعد فرض أحد الزوجين (العمريتان) — ${article('14')}`);
      notes.push('العمريتان: للأم ثلث ما يبقى بعد فرض الزوج أو الزوجة، والباقي للأب.');
    } else {
      fixed('MOTHER', THIRD, '1/3', `الثلث لعدم الفرع الوارث وعدم تعدد الإخوة — ${article('14')}`);
    }
  } else {
    // The father excludes his own mother (art 25); the grandmothers share one sixth (art 14).
    const grandmothers = (['GRANDMOTHER_PATERNAL', 'GRANDMOTHER_MATERNAL'] as const)
      .filter(type => has(type) && !(type === 'GRANDMOTHER_PATERNAL' && father));
    for (const type of grandmothers) {
      fixed(type, div(SIXTH, frac(grandmothers.length)), grandmothers.length > 1 ? '1/6 مشترك' : '1/6',
        `${grandmothers.length > 1 ? 'السدس يقسم بين الجدتين بالتساوي' : 'السدس للجدة'} — ${article('14')}`);
    }
  }

  // Descendants (arts 12 and 19)
  let group: Group | null = null;
  if (has('SON')) {
    group = {
      members: [{ type: 'SON', weight: 2 }, { type: 'DAUGHTER', weight: 1 }],
      basis: `تعصيب، للذكر مثل حظ الأنثيين — ${article('19')}`,
    };
  } else {
    if (has('DAUGHTER')) {
      const single = count('DAUGHTER') === 1;
      fixed('DAUGHTER', single ? HALF : TWO_THIRDS, single ? '1/2' : '2/3',
        `${single ? 'النصف للبنت الواحدة' : 'الثلثان للبنتين فأكثر'} — ${article('12')}`);
    }
    if (has('SON_OF_SON')) {
      group = {
        members: [{ type: 'SON_OF_SON', weight: 2 }, { type: 'DAUGHTER_OF_SON', weight: 1 }],
        basis: `تعصيب أولاد الابن، للذكر مثل حظ الأنثيين — ${article('19')}`,
      };
    } else if (has('DAUGHTER_OF_SON') && count('DAUGHTER') <= 1) {
      const single = count('DAUGHTER_OF_SON') === 1;
      if (has('DAUGHTER')) fixed('DAUGHTER_OF_SON', SIXTH, '1/6', `السدس تكملة الثلثين مع البنت — ${article('12')}`);
      else fixed('DAUGHTER_OF_SON', single ? HALF : TWO_THIRDS, single ? '1/2' : '2/3',
        `${single ? 'النصف لبنت الابن الواحدة' : 'الثلثان لبنتي الابن فأكثر'} — ${article('12')}`);
    }
  }

  // Maternal half-siblings: equal shares for males and females (arts 10 and 26)
  const maternalCount = count('MATERNAL_HALF_BROTHER') + count('MATERNAL_HALF_SISTER');
  const maternalInherit = maternalCount > 0 && !descendant && !father && !grandfather;
  if (maternalInherit) {
    const shared = maternalCount > 1;
    for (const type of ['MATERNAL_HALF_BROTHER', 'MATERNAL_HALF_SISTER'] as const) {
      if (!has(type)) continue;
      fixed(type, mul(shared ? THIRD : SIXTH, frac(count(type), maternalCount)), shared ? '1/3 مشترك' : '1/6',
        `${shared ? 'الثلث لأولاد الأم بالتساوي بين الذكر والأنثى' : 'السدس للواحد من أولاد الأم'} — ${article('10')}`);
    }
  }

  // Full and paternal siblings (arts 13, 19, 20, 28 and 29)
  let siblingGroup: Group | null = null;
  if (siblingsInherit) {
    if (has('FULL_BROTHER')) {
      siblingGroup = {
        members: [{ type: 'FULL_BROTHER', weight: 2 }, { type: 'FULL_SISTER', weight: 1 }],
        basis: `تعصيب الإخوة الأشقاء، للذكر مثل حظ الأنثيين — ${article('19')}`,
      };
    } else if (has('FULL_SISTER') && femaleDescendant) {
      siblingGroup = {
        members: [{ type: 'FULL_SISTER', weight: 1 }],
        basis: `عصبة مع الغير لوجود البنت أو بنت الابن — ${article('20')}`,
      };
    } else {
      const fullSisters = count('FULL_SISTER');
      if (fullSisters > 0) {
        fixed('FULL_SISTER', fullSisters === 1 ? HALF : TWO_THIRDS, fullSisters === 1 ? '1/2' : '2/3',
          `${fullSisters === 1 ? 'النصف للأخت الشقيقة الواحدة' : 'الثلثان للشقيقتين فأكثر'} — ${article('13')}`);
      }
      if (has('PATERNAL_HALF_BROTHER')) {
        siblingGroup = {
          members: [{ type: 'PATERNAL_HALF_BROTHER', weight: 2 }, { type: 'PATERNAL_HALF_SISTER', weight: 1 }],
          basis: `تعصيب الإخوة لأب، للذكر مثل حظ الأنثيين — ${article('19')}`,
        };
        if (grandfather && fullSisters > 0) {
          reviewReasons.push('اجتماع الجد مع أخت شقيقة وأخ لأب: لا تكفي عبارة المادة 22 وحدها لحسم طريقة المقاسمة في هذه الصورة.');
        }
      } else if (has('PATERNAL_HALF_SISTER') && femaleDescendant) {
          siblingGroup = {
          members: [{ type: 'PATERNAL_HALF_SISTER', weight: 1 }],
          basis: `عصبة مع الغير لوجود البنت أو بنت الابن — ${article('20')}`,
        };
      } else if (has('PATERNAL_HALF_SISTER') && fullSisters < 2) {
        const single = count('PATERNAL_HALF_SISTER') === 1;
        if (fullSisters === 1) fixed('PATERNAL_HALF_SISTER', SIXTH, '1/6', `السدس تكملة الثلثين مع الأخت الشقيقة — ${article('13')}`);
        else fixed('PATERNAL_HALF_SISTER', single ? HALF : TWO_THIRDS, single ? '1/2' : '2/3',
          `${single ? 'النصف للأخت لأب الواحدة' : 'الثلثان للأختين لأب فأكثر'} — ${article('13')}`);
      }
    }
  }

  // Father, or the grandfather in his place (arts 9, 21 and 22)
  const ascendant: HeirType | null = father ? 'FATHER' : grandfather ? 'GRANDFATHER_PATERNAL' : null;
  let ascendantResidue = false;
  if (ascendant) {
    const siblingsPresent = grandfather && siblingsInherit
      && (siblingGroup !== null || portions.some(({ type }) => type === 'FULL_SISTER' || type === 'PATERNAL_HALF_SISTER'));
    if (siblingsPresent) {
      const rest = sub(ONE, fixedTotal());
      const units = siblingGroup?.members.reduce((sum, { type, weight }) => sum + count(type) * weight, 0) ?? 0;
      const share = mul(rest, frac(2, 2 + units));
      if (less(share, SIXTH)) {
        fixed(ascendant, SIXTH, '1/6', `السدس للجد لأن المقاسمة أو التعصيب ينقصه عنه — ${article('22')}`);
        notes.push('الجد مع الإخوة: طُبق الحد الأدنى للجد وهو سدس التركة.');
        group = siblingGroup;
      } else if (siblingGroup) {
        group = {
          members: [{ type: ascendant, weight: 2 }, ...siblingGroup.members],
          basis: `الجد يقاسم الإخوة كأخ — ${article('22')}`,
        };
        notes.push('الجد مع الإخوة: قاسم الجد الإخوة كأخ لأن المقاسمة لا تنقصه عن السدس.');
      } else {
        group = { members: [{ type: ascendant, weight: 1 }], basis: `الباقي للجد تعصيبًا مع الأخوات صاحبات الفرض — ${article('22')}` };
      }
    } else {
      if (descendant) fixed(ascendant, SIXTH, '1/6', `السدس لوجود الفرع الوارث — ${article('9')}`);
      ascendantResidue = !maleDescendant;
    }
  }
  if (!group && ascendantResidue && ascendant) {
    group = {
      members: [{ type: ascendant, weight: 1 }],
      basis: descendant ? `الباقي تعصيبًا مع الفرع الوارث المؤنث — ${article('21')}` : `الباقي تعصيبًا — ${article('16 والمادة 17')}`,
    };
  }
  if (!group && !ascendant) {
    group = siblingGroup;
    // Brotherhood, including nephews, comes before uncles (art 17).
    if (!group && !maleDescendant) {
      const next = (['NEPHEW_PATERNAL', 'UNCLE_PATERNAL'] as const).find(has);
      if (next) {
        group = { members: [{ type: next, weight: 1 }], basis: `الباقي تعصيبًا — ${article('17 والمادة 18')}` };
        if (count(next) > 1) notes.push(`حُسب نصيب ${getHeirLabel(next)} بافتراض تساويهم في الدرجة وقوة القرابة، فالشقيق يقدم على من هو لأب.`);
      }
    }
  }

  const total = fixedTotal();

  // Full brothers join the mother's children in the third when nothing is left (art 10)
  if (has('FULL_BROTHER') && siblingsInherit && maternalInherit && maternalCount > 1 && !less(total, ONE)) {
    const heads = maternalCount + count('FULL_BROTHER') + count('FULL_SISTER');
    const basis = `المشتركة: يقسم الثلث بالتساوي بين أولاد الأم والأشقاء — ${article('10')}`;
    const others = portions.filter(({ type }) => type !== 'MATERNAL_HALF_BROTHER' && type !== 'MATERNAL_HALF_SISTER');
    for (const type of ['MATERNAL_HALF_BROTHER', 'MATERNAL_HALF_SISTER', 'FULL_BROTHER', 'FULL_SISTER'] as const) {
      if (has(type)) others.push({ type, value: mul(THIRD, frac(count(type), heads)), shareType: 'fard', label: '1/3 مشترك', basis });
    }
    notes.push('المسألة المشتركة: شارك الإخوة الأشقاء أولاد الأم في الثلث لأن الفروض استغرقت التركة.');
    return { portions: others, remainder: ZERO, remainderReason: null, awlTotal: null, notes, reviewReasons };
  }

  if (less(ONE, total)) {
    for (const portion of portions) portion.value = div(portion.value, total);
    notes.push(`العول: زادت الفروض على التركة فقُسمت بنسبة أنصبة أصحابها — ${article('15')}.`);
    return { portions, remainder: ZERO, remainderReason: null, awlTotal: total, notes, reviewReasons };
  }

  const rest = sub(ONE, total);
  const settled = (remainder: Fraction = ZERO, remainderReason: string | null = null): Distribution =>
    ({ portions, remainder, remainderReason, awlTotal: null, notes, reviewReasons });
  if (rest.n === 0n) return settled();

  if (group) {
    const members = group.members.filter(({ type }) => has(type));
    const units = members.reduce((sum, { type, weight }) => sum + count(type) * weight, 0);
    for (const { type, weight } of members) {
      const value = mul(rest, frac(count(type) * weight, units));
      const existing = portions.find(portion => portion.type === type);
      if (existing) {
        existing.value = add(existing.value, value);
        existing.shareType = 'fard_tasib';
        existing.basis = `${existing.basis}، و${group.basis}`;
      } else {
        portions.push({ type, value, shareType: "ta'sib", label: null, basis: group.basis });
      }
    }
    return settled();
  }

  // Radd to blood relatives by their fixed shares (art 30)
  const relatives = portions.filter(({ type }) => type !== 'HUSBAND' && type !== 'WIFE');
  if (relatives.length > 0) {
    const relativesTotal = relatives.reduce((sum, { value }) => add(sum, value), ZERO);
    for (const portion of relatives) {
      portion.value = add(portion.value, mul(rest, div(portion.value, relativesTotal)));
      portion.shareType = 'fard_radd';
      portion.basis += ` + رد (المادة 30)`;
    }
    notes.push('الرد: لا يوجد عاصب، فرُد الباقي على أصحاب الفروض من الأقارب بنسبة فروضهم دون الزوجين.');
    return settled();
  }

  // Daughter's children are the first class of distant kindred (arts 31, 32 and 38)
  const daughterChildren = (['SON_OF_DAUGHTER', 'DAUGHTER_OF_DAUGHTER'] as const).filter(has);
  if (daughterChildren.length > 0) {
    const units = count('SON_OF_DAUGHTER') * 2 + count('DAUGHTER_OF_DAUGHTER');
    for (const type of daughterChildren) {
      portions.push({
        type, shareType: 'rahim', label: null,
        value: mul(rest, frac(count(type) * (type === 'SON_OF_DAUGHTER' ? 2 : 1), units)),
        basis: `الإرث بالرحم، للذكر مثل حظ الأنثيين — ${article('31 والمادة 38')}`,
      });
    }
    notes.push('لا يوجد عاصب ولا صاحب فرض من الأقارب، فورث أولاد البنت الباقي بوصفهم من ذوي الأرحام.');
    return settled();
  }

  if (options.hasDistantKindred) {
    return settled(rest, `الباقي لذوي الأرحام، ولا يرد على أحد الزوجين مع وجودهم — ${article('30 والمادة 31')}. توزيعه بينهم يحتاج مراجعة متخصص.`);
  }
  for (const portion of portions) {
    portion.value = ONE;
    portion.shareType = 'fard_radd';
    portion.basis += ` + رد (المادة 30)`;
  }
  if (portions.length > 0) {
    notes.push('رُد الباقي على الزوج أو الزوجة بافتراض عدم وجود أي عاصب أو صاحب فرض من الأقارب أو أحد من ذوي الأرحام.');
    return settled();
  }
  return settled(rest, `لا يوجد وارث مستحق بين المذكورين — ${article('4')}`);
}

interface ObligatoryBequest {
  portions: Portion[];
  total: Fraction;
  notes: string[];
  reviewReasons: string[];
}

const SON_BRANCH = ['SON_OF_SON', 'DAUGHTER_OF_SON'] as const;
const DAUGHTER_BRANCH = ['SON_OF_DAUGHTER', 'DAUGHTER_OF_DAUGHTER'] as const;

/** Law 71/1946 art 76: what the dead child would have inherited, up to a third in all. */
function obligatoryBequest(counts: Counts, base: Distribution, options: InheritanceOptions): ObligatoryBequest {
  const count = (type: HeirType) => counts[type] ?? 0;
  const inherits = (type: HeirType) => base.portions.some(portion => portion.type === type && portion.value.n > 0n);
  const isOwed = (branch: readonly HeirType[]) => branch.some(type => count(type) > 0) && !branch.some(inherits);
  const sonBranch = isOwed(SON_BRANCH);
  const daughterBranch = isOwed(DAUGHTER_BRANCH);
  const none: ObligatoryBequest = { portions: [], total: ZERO, notes: [], reviewReasons: [] };
  if (!sonBranch && !daughterBranch) return none;

  if ((sonBranch && options.multipleSonBranches) || (daughterBranch && options.multipleDaughterBranches)) {
    return { ...none, reviewReasons: ['الأحفاد المستحقون لوصية واجبة من أكثر من أصل متوفى، ونصيب كل أصل يقسم على فرعه وحده (المادة 76 من قانون الوصية 71 لسنة 1946).'] };
  }

  const originShares = (sonAlive: boolean) => {
    const living: Counts = { ...counts, SON_OF_DAUGHTER: 0, DAUGHTER_OF_DAUGHTER: 0 };
    if (sonAlive) Object.assign(living, { SON: count('SON') + 1, SON_OF_SON: 0, DAUGHTER_OF_SON: 0 });
    if (daughterBranch) living.DAUGHTER = count('DAUGHTER') + 1;
    const { portions } = distribute(living, options);
    const each = (type: 'SON' | 'DAUGHTER') =>
      div(portions.find(portion => portion.type === type)?.value ?? ZERO, frac(living[type] || 1));
    const son = sonBranch ? each('SON') : ZERO;
    const daughter = daughterBranch ? each('DAUGHTER') : ZERO;
    const sum = add(son, daughter);
    const scale = less(THIRD, sum) ? div(THIRD, sum) : ONE;
    return { son: mul(son, scale), daughter: mul(daughter, scale), capped: less(THIRD, sum) };
  };

  const shares = originShares(sonBranch);
  if (daughterBranch && !sonBranch && SON_BRANCH.some(inherits)) {
    const alternative = originShares(true);
    if (less(shares.daughter, alternative.daughter) || less(alternative.daughter, shares.daughter)) {
      return { ...none, reviewReasons: ['أولاد ابن وارثون مع أولاد بنت متوفاة: يختلف مقدار الوصية الواجبة بحسب افتراض حياة الابن المتوفى.'] };
    }
  }

  const portions: Portion[] = [];
  const split = (branch: readonly [HeirType, HeirType], share: Fraction, parent: string) => {
    const units = count(branch[0]) * 2 + count(branch[1]);
    branch.forEach((type, index) => {
      if (count(type) === 0 || share.n === 0n) return;
      portions.push({
        type, shareType: 'wasiyya_wajiba', label: null,
        value: mul(share, frac(count(type) * (index === 0 ? 2 : 1), units)),
        basis: `وصية واجبة بقدر نصيب ${parent} لو كان حيًا في حدود الثلث — المادة 76 من قانون الوصية 71 لسنة 1946`,
      });
    });
  };
  if (sonBranch) split(SON_BRANCH, shares.son, 'الابن المتوفى');
  if (daughterBranch) split(DAUGHTER_BRANCH, shares.daughter, 'البنت المتوفاة');

  return {
    portions,
    total: add(shares.son, shares.daughter),
    reviewReasons: [],
    notes: [
      `أُخرجت وصية واجبة للأحفاد غير الوارثين قبل توزيع الميراث${shares.capped ? '، وخُفضت إلى ثلث التركة' : ''}.`,
      'يفترض ذلك أن والد الأحفاد أو والدتهم توفي قبل المورث أو معه، وأن المورث لم يعطهم في حياته بغير عوض ما يساوي نصيبهم ولم يوص لهم به.',
    ],
  };
}

/** Shares whole piastres by the largest remainder, so the parts add up exactly. */
function allocate(total: bigint, parts: Fraction[]): bigint[] {
  const floors = parts.map(part => (total * part.n) / part.d);
  const wanted = parts.reduce((sum, part) => add(sum, part), ZERO);
  let left = (total * wanted.n) / wanted.d - floors.reduce((sum, value) => sum + value, 0n);
  const byRemainder = parts
    .map((part, index) => ({ index, rest: frac((total * part.n) % part.d, part.d) }))
    .sort((a, b) => (less(b.rest, a.rest) ? -1 : less(a.rest, b.rest) ? 1 : a.index - b.index));
  for (const { index } of byRemainder) {
    if (left <= 0n) break;
    floors[index] += 1n;
    left -= 1n;
  }
  return floors;
}

const toPiastres = (value: number): bigint => BigInt(Math.round(Math.max(0, Number.isFinite(value) ? value : 0) * 100));
const toPounds = (value: bigint): number => Number(value) / 100;
const round2 = (value: number): number => Math.round(value * 100) / 100;

export function calculateInheritance(
  estate: EstateInput,
  heirs: HeirInput[],
  options: InheritanceOptions = {},
): InheritanceResult {
  const total = toPiastres(estate.totalValue);
  const debts = toPiastres(estate.debts);
  const net = total > debts ? total - debts : 0n;
  const empty: InheritanceResult = {
    status: 'ok', shares: [], totalDistributed: 0, remainingEstate: 0, remainderReason: null,
    bequestAmount: 0, isOversubscribed: false, awlRate: null, warnings: [], reviewReasons: [],
  };

  const counts: Counts = {};
  for (const { type, count } of heirs) {
    const whole = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
    if (whole > 0) counts[type] = (counts[type] ?? 0) + whole;
  }
  const present = HEIR_CATEGORIES.filter(({ type }) => counts[type]);

  if (total === 0n) return { ...empty, warnings: ['قيمة التركة يجب أن تكون أكبر من صفر'] };
  if (present.length === 0) {
    return { ...empty, remainingEstate: toPounds(net), remainderReason: 'لم يُحدد أي وارث.', warnings: ['لم يتم إضافة أي ورثة'] };
  }

  const needsReview = (reviewReasons: string[]): InheritanceResult => ({
    ...empty, status: 'needs_review', reviewReasons,
    remainingEstate: toPounds(net), remainderReason: 'لم توزع التركة لأن المسألة تحتاج مراجعة متخصص.',
  });

  const inputErrors = present
    .filter(({ type, maxCount }) => maxCount !== null && counts[type]! > maxCount)
    .map(({ arabicLabel, maxCount }) => `عدد ${arabicLabel} لا يزيد على ${maxCount}.`);
  if (counts.HUSBAND && counts.WIFE) inputErrors.push('لا يجتمع زوج وزوجة في تركة واحدة. راجع بيانات الورثة.');
  if (inputErrors.length > 0) return needsReview(inputErrors);

  const base = distribute(counts, options);
  if (base.reviewReasons.length > 0) return needsReview(base.reviewReasons);
  const obligatory = obligatoryBequest(counts, base, options);
  if (obligatory.reviewReasons.length > 0) return needsReview(obligatory.reviewReasons);

  // The obligatory bequest comes first; the optional one takes what is left of the third (arts 78-79).
  const obligatoryAmount = (net * obligatory.total.n) / obligatory.total.d;
  const optionalLimit = net / 3n - obligatoryAmount;
  const requested = toPiastres(estate.bequests);
  const bequest = requested > optionalLimit ? (optionalLimit > 0n ? optionalLimit : 0n) : requested;
  const distributable = net - obligatoryAmount - bequest;

  const warnings = [...obligatory.notes, ...base.notes];
  if (debts >= total) warnings.push('الديون تستغرق التركة، فلا يبقى ما يوزع على الورثة.');
  if (requested > bequest) {
    warnings.push(`خُفضت الوصية الاختيارية إلى ${toPounds(bequest)} جنيه لأن مجموع الوصايا لا يجاوز ثلث التركة إلا بإجازة الورثة.`);
  }
  if (requested > 0n && obligatory.portions.length > 0) {
    warnings.push('اجتمعت وصية واجبة مع وصية اختيارية: قُدمت الواجبة، ويلزم أن يراجع متخصص مقدار الاختيارية.');
  }

  const paid = base.portions.filter(({ value }) => value.n > 0n);
  const excluded = present.filter(({ type }) =>
    !paid.some(portion => portion.type === type) && !obligatory.portions.some(portion => portion.type === type));
  if (excluded.length > 0) {
    warnings.push(`لا يستحقون نصيبًا في هذه المسألة لحجبهم أو لاستغراق التركة: ${excluded.map(({ arabicLabel }) => arabicLabel).join('، ')}.`);
  }

  const toShare = (portion: Portion, amount: bigint): HeirShare => {
    const count = counts[portion.type]!;
    return {
      heirType: portion.type,
      count,
      shareType: portion.shareType,
      fraction: portion.label,
      totalAmount: toPounds(amount),
      perPersonAmount: round2(toPounds(amount) / count),
      percentage: net > 0n ? round2(Number(amount * 1000000n / net) / 10000) : 0,
      legalBasis: portion.basis,
    };
  };

  const obligatoryAmounts = obligatory.portions.length > 0
    ? allocate(obligatoryAmount, obligatory.portions.map(({ value }) => div(value, obligatory.total)))
    : [];
  const heirAmounts = allocate(distributable, [...paid.map(({ value }) => value), base.remainder]);
  const remaining = heirAmounts[paid.length];

  return {
    status: 'ok',
    shares: [
      ...obligatory.portions.map((portion, index) => toShare(portion, obligatoryAmounts[index])),
      ...paid.map((portion, index) => toShare(portion, heirAmounts[index])),
    ],
    totalDistributed: toPounds(obligatoryAmount + distributable - remaining),
    remainingEstate: toPounds(remaining),
    remainderReason: remaining > 0n ? base.remainderReason : null,
    bequestAmount: toPounds(bequest),
    isOversubscribed: base.awlTotal !== null,
    awlRate: base.awlTotal ? toNumber(div(ONE, base.awlTotal)) : null,
    warnings,
    reviewReasons: [],
  };
}
