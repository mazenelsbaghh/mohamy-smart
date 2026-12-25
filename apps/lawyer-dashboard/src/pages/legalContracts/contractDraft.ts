import type { OfficeOption } from '../../components/forms/OfficeRecordPicker';
import { caseContentKey } from '../../utils/caseContentStorage';
import type { ContractWizardForm } from './AddNewContractsForm';

export type ContractDraft = {
  values: ContractWizardForm;
  client: OfficeOption | null;
  stage: number;
  useTemplate: boolean;
  templateId?: string;
  appliedClauses: string;
};

const draftKey = (userId: string) => caseContentKey('contract-draft', userId);

/** Ignores what the wizard fills in by itself: the type, the default roles and the template clauses. */
export function hasContractInput(values: ContractWizardForm, appliedClauses: string) {
  const typed = [
    values.clientId, values.customContractName, values.clientObligations, values.subject, values.assetDescription,
    values.financialValue, values.paymentTerms, values.duration, values.startDate, values.deliveryTerms,
    values.guarantees, values.terminationTerms, values.jurisdiction, values.notes,
    ...values.parties.flatMap(party => [party.name, party.nationalId, party.address, party.obligations]),
  ];
  return typed.some(value => value?.trim()) || (values.customClauses ?? '') !== appliedClauses;
}

export function readContractDraft(userId?: string): ContractDraft | null {
  if (!userId) return null;
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey(userId)) || 'null') as ContractDraft | null;
    return draft?.values && Array.isArray(draft.values.parties) && draft.values.parties.length ? draft : null;
  } catch { return null; }
}

export function saveContractDraft(userId: string | undefined, draft: ContractDraft) {
  if (!userId) return;
  try { sessionStorage.setItem(draftKey(userId), JSON.stringify(draft)); } catch { /* The open form still works. */ }
}

export function clearContractDraft(userId?: string) {
  if (!userId) return;
  try { sessionStorage.removeItem(draftKey(userId)); } catch { /* storage unavailable */ }
}
