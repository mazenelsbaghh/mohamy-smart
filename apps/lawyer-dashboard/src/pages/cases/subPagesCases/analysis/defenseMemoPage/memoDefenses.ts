import type { TDefense, TDefenses } from '../../../../../redux/shared/workflowTypes';

const groups = [
  ['defensesFormal', 'Formal', 'دفع شكلي'],
  ['defensesSubstantive', 'Substantive', 'دفع موضوعي'],
  ['defensesEvidentiary', 'Evidentiary', 'دفع متعلق بالأدلة'],
] as const;

export type MemoDefense = TDefense & { type: typeof groups[number][1]; categoryLabel: string };

export function listMemoDefenses(defenses: TDefenses | undefined): MemoDefense[] {
  return groups.flatMap(([group, type, categoryLabel]) => (defenses?.[group] ?? []).map((defense, index) => {
    const hasId = Boolean(defense.id?.trim());
    const legacyTitle = hasId ? '' : defense.defenseTitle.trim().replace(/\s+/g, '-').slice(0, 48);
    return {
      ...defense,
      id: hasId ? defense.id : `local-${type.toLowerCase()}-${index}-${legacyTitle || 'untitled'}`,
      isLocal: defense.isLocal || !hasId || defense.id === '00000000-0000-0000-0000-000000000000',
      type,
      categoryLabel,
    };
  }));
}

export function selectMemoDefenses(defenses: MemoDefense[], explanations: Record<string, unknown>, excludedIds: string[]) {
  return defenses.filter(defense => explanations[defense.id] && !excludedIds.includes(defense.id));
}

export function finalRequirementsDefenseSelection(defenses: MemoDefense[]) {
  return defenses.map(({ id, isLocal, type, defenseTitle, basisFromCase, scope, strength }) =>
    isLocal ? { type, defenseTitle, basisFromCase, scope, strength } : { id });
}

export type FinalRequirementsDefenseSelection = ReturnType<typeof finalRequirementsDefenseSelection>;
