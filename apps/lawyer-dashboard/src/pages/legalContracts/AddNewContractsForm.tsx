import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import usePageTitle from '../../hooks/usePageTitle';
import './OfficeContracts.css';
import { OfficeHeader, OfficeContext, OfficeSteps, OfficeButton } from '../../components/office/OfficeUI';
import React, { useEffect, useId, useMemo, useRef, useState, type ReactNode } from'react';
import { useForm, Controller, useFieldArray, type FieldPathByValue, type UseFormRegisterReturn } from'react-hook-form';
import { useDispatch, useSelector } from'react-redux';
import { Link, useLocation, useNavigate, useSearchParams } from'react-router-dom';
import { contractDirectoryPath } from './contractDirectoryPath';
import { ArrowLeft, FileSignature, FileText, Landmark, ListChecks, LoaderCircle, Plus, Sparkles, Trash2, UsersRound, Wand2 } from'lucide-react';
import FormModal from '../../components/ui/form/FormModal';
import type { AppDispatch, RootState } from'../../redux/store';
import { fetchContractTypes, createLegalContract } from'../../redux/legalContracts/legalContractsSlice';
import { OfficeRecordPicker, type OfficeOption } from '../../components/forms/OfficeRecordPicker';
import type { TClient, TCreateLegalContractRequest } from'../../types/types';
import api from'../../APIs/api';
import { API_ROUTES } from'../../APIs/routes';
import { sileo } from"sileo";
import { motion } from'framer-motion';
import { useContractTemplates, type OfficeContractTemplate } from './officeContractTemplates';
import { axiosErrorHandler } from '@mohamy/shared-api';
import { parseGeneratedContractSuggestions } from'./contractSuggestionParser';
import { clearContractDraft, hasContractInput, readContractDraft, saveContractDraft } from './contractDraft';
import { ContractCost, ContractDraftError } from './ContractPoints';
import { useUnsavedWork } from '../../hooks/useUnsavedWork';

type TParty = {
 name: string;
 role: string;
 nationalId?: string;
 address?: string;
 obligations?: string;
};

export type ContractWizardForm = TCreateLegalContractRequest & {
 customContractName?: string;
 clientRole?: string;
 clientObligations?: string;
 parties: TParty[];
 subject: string;
 assetDescription?: string;
 financialValue?: string;
 paymentTerms?: string;
 duration?: string;
 startDate?: string;
 deliveryTerms?: string;
 guarantees?: string;
 terminationTerms?: string;
 jurisdiction?: string;
 copiesCount?: string;
 notes?: string;
};

type ContractTextField = FieldPathByValue<ContractWizardForm, string | undefined | null>;

type ContractProposal = {
  fieldName: ContractTextField;
  label: string;
  original: string;
  text: string;
  context: string;
  trigger: HTMLButtonElement;
};

function suggestionContext(values: ContractWizardForm) {
  return JSON.stringify([
    values.contractTypeCode, values.customContractName, values.clientId, values.clientRole,
    values.subject, values.financialValue, values.duration, values.startDate,
    values.parties.map(({ name, role }) => [name, role]),
  ]);
}

const rolePresets: Record<string, { clientRole: string; counterpartyRole: string; subjectPlaceholder: string }> = {
 lease: { clientRole:'مؤجر', counterpartyRole:'مستأجر', subjectPlaceholder:'إيجار شقة سكنية بالدور الثالث بالعقار رقم ...' },
 sale: { clientRole:'بائع', counterpartyRole:'مشتري', subjectPlaceholder:'بيع سيارة/عقار/منقول موصوف وصفًا نافيًا للجهالة' },
 employment: { clientRole:'صاحب عمل', counterpartyRole:'عامل', subjectPlaceholder:'تعيين موظف بوظيفة ... لدى ...' },
 partnership: { clientRole:'شريك أول', counterpartyRole:'شريك ثان', subjectPlaceholder:'تأسيس شراكة في نشاط ... بنسبة أرباح ...' },
 services: { clientRole:'مقدم خدمة', counterpartyRole:'متلقي خدمة', subjectPlaceholder:'تقديم خدمات ... وفق نطاق عمل محدد' },
 loan: { clientRole:'مقرض', counterpartyRole:'مقترض', subjectPlaceholder:'قرض نقدي بمبلغ ... مع ميعاد رد محدد' },
 contractor: { clientRole:'صاحب عمل', counterpartyRole:'مقاول', subjectPlaceholder:'تنفيذ أعمال مقاولة/تشطيبات في ...' },
 agency: { clientRole:'موكل', counterpartyRole:'وكيل', subjectPlaceholder:'منح وكالة تجارية في نطاق ...' },
 power_attorney: { clientRole:'موكل', counterpartyRole:'وكيل', subjectPlaceholder:'توكيل رسمي/خاص في التصرف أو الإدارة أو التقاضي' },
 other: { clientRole:'طرف أول', counterpartyRole:'طرف ثان', subjectPlaceholder:'اكتب محل العقد بدقة' },
};



const nonEmpty = (value?: string | null) => (value ||'').trim();

const FIELD_PROMPTS: Record<string, string> = {
 financialValue:'اقترح مقابلًا ماليًا مناسبًا (رقم بالجنيه المصري) لهذا العقد.',
 paymentTerms:'اقترح طريقة سداد مناسبة (دفعة مقدمة، أقساط، تحويل بنكي) مع تفاصيلها.',
 duration:'اقترح مدة مناسبة لهذا العقد.',
 deliveryTerms:'اقترح صياغة لبند التسليم أو بدء التنفيذ.',
 guarantees:'اقترح صياغة لبند الضمانات أو الشرط الجزائي.',
 terminationTerms:'اقترح صياغة لبند الفسخ والإنهاء (متى يفسخ، إنذار مسبق، آثار الفسخ).',
 jurisdiction:'اقترح المحكمة المختصة وآلية فض النزاع.',
 customClauses:'اقترح بنودًا خاصة إضافية مناسبة لهذا العقد، كل بند في سطر مستقل.',
 assetDescription:'اقترح وصفًا تفصيليًا للعين/الخدمة/المبيع المناسب لهذا العقد.',
 obligations:'اقترح قائمة التزامات لهذا الطرف، كل التزام في سطر مستقل.',
};

type ContractFieldValue = { label?: string; value?: string | null; draftFallback?: string; multiline?: boolean };
type ContractReviewSection = {
  title: string;
  stage: number;
  editField?: ContractTextField;
  partyIndex?: number;
  fields: ContractFieldValue[];
};
type ContractStagePosition = { stage: number; focus?: ContractTextField | 'invalid'; reviewSection?: string };

function buildContractSections(
  values: ContractWizardForm,
  client?: Partial<TClient>,
  contractTypeName?: string,
): ContractReviewSection[] {
  const preset = rolePresets[values.contractTypeCode] ?? rolePresets.other;
  const customName = values.contractTypeCode === 'other' ? nonEmpty(values.customContractName) : '';
  return [
    { title: 'نوع العقد المطلوب', stage: 0, editField: 'contractTypeCode', fields: [
      { value: customName || contractTypeName || values.contractTypeCode },
    ] },
    { title: 'الطرف الأول (الموكل)', stage: 1, editField: 'clientId', fields: [
      { label: 'الاسم', value: client?.clientName || 'الموكل المسجل' },
      { label: 'الصفة في العقد', value: nonEmpty(values.clientRole) || preset.clientRole },
      { label: 'الرقم القومي', value: client?.nationalId },
      { label: 'العنوان', value: client?.address },
      { label: 'الهاتف', value: client?.phoneNumber },
      { label: 'الالتزامات', value: nonEmpty(values.clientObligations), multiline: true },
    ] },
    ...values.parties.map<ContractReviewSection>((party, index) => ({
      title: `الطرف ${index + 2}`,
      stage: 1,
      editField: `parties.${index}.name`,
      partyIndex: index,
      fields: [
        { label: 'الاسم', value: nonEmpty(party.name), draftFallback: '[................]' },
        { label: 'الصفة في العقد', value: nonEmpty(party.role) || (index === 0 ? preset.counterpartyRole : 'طرف') },
        { label: 'الرقم القومي/السجل', value: nonEmpty(party.nationalId) },
        { label: 'العنوان', value: nonEmpty(party.address) },
        { label: 'الالتزامات', value: nonEmpty(party.obligations), multiline: true },
      ],
    })),
    { title: 'محل العقد', stage: 2, editField: 'subject', fields: [
      { value: nonEmpty(values.subject) },
      { label: 'وصف المال/العين/الخدمة', value: nonEmpty(values.assetDescription) },
    ] },
    { title: 'المقابل والمدة', stage: 2, editField: 'financialValue', fields: [
      { label: 'المقابل المالي', value: nonEmpty(values.financialValue), draftFallback: 'غير محدد، استخدم خانة تعبئة.' },
      { label: 'طريقة ومواعيد السداد', value: nonEmpty(values.paymentTerms) },
      { label: 'مدة العقد', value: nonEmpty(values.duration), draftFallback: 'غير محددة، استخدم خانة تعبئة إن كانت لازمة.' },
      { label: 'تاريخ البداية', value: nonEmpty(values.startDate) },
      { label: 'التسليم/بدء التنفيذ', value: nonEmpty(values.deliveryTerms) },
    ] },
    { title: 'الالتزامات والبنود', stage: 2, editField: 'guarantees', fields: [
      { label: 'الضمانات/الشرط الجزائي', value: nonEmpty(values.guarantees) },
      { label: 'الفسخ والإنهاء', value: nonEmpty(values.terminationTerms) },
      { label: 'المحكمة المختصة/فض النزاع', value: nonEmpty(values.jurisdiction) },
      { label: 'عدد النسخ', value: nonEmpty(values.copiesCount) },
      { label: 'ملاحظات إضافية', value: nonEmpty(values.notes) },
    ] },
  ];
}

function buildStructuredDetails(sections: ContractReviewSection[]) {
  return [
    'بيانات منظمة لصياغة عقد قانوني مصري:',
    ...sections.flatMap(({ title, fields }) => [
      `=== ${title} ===`,
      ...fields.flatMap(({ label, value, draftFallback, multiline }) => {
        const text = value || draftFallback;
        if (!text) return [];
        if (!label) return [text];
        return [`${label}:${multiline ? '\n' : ' '}${text}`];
      }),
    ]),
    'تعليمات صياغة مهمة:',
    '- اعتبر المحامي محررًا للعقد وليس طرفًا فيه، إلا إذا ورد خلاف ذلك صراحة.',
    '- لا تخترع بيانات غير مذكورة، واستخدم [................] للبيانات الناقصة.',
    '- أخرج عقدًا مرتبًا ببنود مرقمة وعناوين واضحة قابلة للطباعة.',
  ].join('\n');
}

type ContractFieldProps = {
  label: string;
  registration: UseFormRegisterReturn;
  placeholder?: string;
  error?: string;
  rows?: number;
  maxLength?: number;
  action?: (label: string) => ReactNode;
};

function ContractField({ label, registration, placeholder, error, rows, maxLength, action }: ContractFieldProps) {
  const id = useId();
  const props = {
    ...registration,
    id,
    placeholder,
    maxLength,
    'aria-invalid': Boolean(error),
    'aria-describedby': error ? `${id}-error` : undefined,
  };
  return (
    <div className="office-field office-contract-field">
      <div className="office-contract-field-heading">
        <label htmlFor={id}>{label}</label>
        {action?.(label)}
      </div>
      {rows ? <textarea {...props} rows={rows} /> : <input {...props} />}
      {error && <span id={`${id}-error`} role="alert">{error}</span>}
    </div>
  );
}

const ContractWizard = ({ onRestart }: { onRestart: () => void }) => {
  usePageTitle('صياغة عقد جديد');
 const dispatch = useDispatch<AppDispatch>();
 const navigate = useNavigate();
 const { state: directoryState } = useLocation();

 const { contractTypes, isLoadingTypes, isGenerating, error } = useSelector((state: RootState) => state.legalContracts);
  const userId = useSelector((state: RootState) => state.auth.user?.userId);
  const [restoredDraft] = useState(() => readContractDraft(userId));
  const [clientOption, setClientOption] = useState<OfficeOption | null>(restoredDraft?.client ?? null);
 const contractTypeId = useId();
 const templateLabelId = useId();

 const [generatingField, setGeneratingField] = useState<string | null>(null);
 const [generatingAll, setGeneratingAll] = useState(false);
 const [proposal, setProposal] = useState<ContractProposal | null>(null);
 const isSuggesting = generatingAll || Boolean(generatingField);
 const suggestionRequest = useRef<AbortController | null>(null);
 const submittingDraft = useRef(false);
 const wizardMounted = useRef(false);
 useEffect(() => {
   wizardMounted.current = true;
   return () => {
     wizardMounted.current = false;
     suggestionRequest.current?.abort();
   };
 }, []);

 const stages=['اختيار الصيغة','الأطراف','البنود','المراجعة'];
 const [position, setPosition] = useState<ContractStagePosition | undefined>(restoredDraft ? { stage: restoredDraft.stage } : undefined);
 const stage = position?.stage ?? 0;
 const isEditingFromReview = stage !== 3 && Boolean(position?.reviewSection);
 const nextStage = isEditingFromReview ? 3 : stage + 1;
 const nextStageLabel = stage === 0 && !isEditingFromReview ? 'بيانات الأطراف' : stages[nextStage] ?? 'صياغة العقد';
 const wizardRef = useRef<HTMLFormElement>(null);
 const templateSelectRef = useRef<HTMLSelectElement>(null);
 const showStage = (target: number, focus?: ContractStagePosition['focus'], reviewSection?: string) => {
   if (target !== stage || focus || reviewSection) setPosition({ stage: target, focus, reviewSection });
 };
 useEffect(() => {
   const wizard = wizardRef.current;
   if (!wizard || !position) return;
   const { focus, reviewSection } = position;
   const reviewButton = position.stage === 3 && reviewSection
     ? wizard.querySelector<HTMLButtonElement>(`[data-review-edit="${CSS.escape(reviewSection)}"]`)
     : undefined;
   const field = focus === 'invalid'
     ? wizard.querySelector<HTMLElement>('section:not([hidden]) [aria-invalid="true"]:not(:disabled)')
     : focus ? wizard.querySelector<HTMLElement>(`[name="${CSS.escape(focus)}"]`) : undefined;
   const templateSelector = focus === 'contractTypeCode' ? templateSelectRef.current : undefined;
   const target = reviewButton ?? templateSelector ?? field;
   if (target?.getClientRects().length) {
     target.focus({ preventScroll: true });
     (target.closest('.office-field, .office-contract-party-heading') ?? target)
       .scrollIntoView({ block: 'center', behavior: 'instant' });
     return;
   }
   window.scrollTo({ top: 0 });
   wizard.querySelector<HTMLElement>('section:not([hidden]) > [data-stage-heading]')?.focus({ preventScroll: true });
 }, [position]);
 const [searchParams] = useSearchParams();
 const requestedTemplate = searchParams.get('template');
 const [useTemplate, setUseTemplate] = useState(restoredDraft?.useTemplate ?? true);
 const [selectedTemplateId, setSelectedTemplateId] = useState<string | undefined>(restoredDraft?.templateId);
 const [templateName, setTemplateName] = useState('');
 const [savingTemplate, setSavingTemplate] = useState(false);
 const [submissionError, setSubmissionError] = useState<string | null>(null);
 const lastAppliedClauses = useRef(restoredDraft?.appliedClauses ?? '');
 const { templates, favorites, setTemplates, loading: templatesLoading, failed: templatesFailed, retry: retryTemplates } = useContractTemplates();
 const { control, register, handleSubmit, trigger, watch, setValue, getValues, formState: { errors } } = useForm<ContractWizardForm>({
 mode:'onChange',
 defaultValues: restoredDraft?.values ?? {
 clientId:'',
 contractTypeCode:'',
 details:'',
 customClauses:'',
 customContractName:'',
 clientRole:'',
 clientObligations:'',
 parties: [
 { name:'', role:'', nationalId:'', address:'', obligations:'' },
 ],
 subject:'',
 assetDescription:'',
 financialValue:'',
 paymentTerms:'',
 duration:'',
 startDate:'',
 deliveryTerms:'',
 guarantees:'',
 terminationTerms:'',
 jurisdiction:'',
 copiesCount:'2',
 notes:'',
 },
 });

 const { fields: partyFields, append: appendParty, remove: removeParty } = useFieldArray({
 control,
 name:'parties',
 });

 const releaseUnsaved = useUnsavedWork(() => hasContractInput(getValues(), lastAppliedClauses.current),
   'لم تُرسل بيانات العقد للصياغة بعد. إذا غادرت الصفحة ستبقى كمسودة في هذه النافذة حتى تعود إليها أو تسجّل الخروج.');
 useEffect(() => {
   const saveDraft = () => {
     const values = getValues();
     const appliedClauses = lastAppliedClauses.current;
     if (!hasContractInput(values, appliedClauses)) { clearContractDraft(userId); return; }
     saveContractDraft(userId, { values, client: clientOption, stage, useTemplate, templateId: selectedTemplateId, appliedClauses });
   };
   saveDraft();
   const subscription = watch(saveDraft);
   return () => subscription.unsubscribe();
 }, [clientOption, getValues, selectedTemplateId, stage, useTemplate, userId, watch]);

 const selectedContractType = watch('contractTypeCode');
 const appliedTemplate = templates.find(item => item.id === selectedTemplateId);
 const displayedTemplate = appliedTemplate ?? (selectedTemplateId === undefined && useTemplate
   ? (requestedTemplate ? templates.find(item => item.id === requestedTemplate) : templates[0]) : undefined);
 const displayedContractType = useTemplate ? displayedTemplate?.contractTypeCode : selectedContractType;
 const customClauses = watch('customClauses') ?? '';
 const includedClauses = (customClauses === lastAppliedClauses.current
   ? displayedTemplate?.clauses ?? customClauses : customClauses).split(/\r?\n/).filter(line => line.trim());

 function changeContractType(code: string) {
   const previous = rolePresets[getValues('contractTypeCode')] ?? rolePresets.other;
   const next = rolePresets[code] ?? rolePresets.other;
   const clientRole = getValues('clientRole');
   const counterpartyRole = getValues('parties.0.role');
   setValue('contractTypeCode', code, { shouldValidate: true });
   if (!clientRole || clientRole === previous.clientRole) {
     setValue('clientRole', next.clientRole, { shouldValidate: true });
   }
   if (!counterpartyRole || counterpartyRole === previous.counterpartyRole) {
     setValue('parties.0.role', next.counterpartyRole, { shouldValidate: true });
   }
 }

 function syncTemplateClauses(clauses: string) {
   if ((getValues('customClauses') ?? '') !== lastAppliedClauses.current) return;
   lastAppliedClauses.current = clauses;
   setValue('customClauses', clauses, { shouldDirty: true });
 }

 function selectTemplate(template: OfficeContractTemplate) {
   setSelectedTemplateId(template.id);
   changeContractType(template.contractTypeCode);
   syncTemplateClauses(template.clauses);
 }

 async function saveTemplate() {
   const clauses = (getValues('customClauses') ?? '').trim();
   if (!templateName.trim() || !selectedContractType || !clauses || savingTemplate) return;
   setSavingTemplate(true);
   try {
     const { data } = await api.post<{ data: OfficeContractTemplate }>('/LegalContracts/templates', {
       title: templateName, contractTypeCode: selectedContractType, clauses,
     });
     setTemplates(items => [data.data, ...items.filter(item => item.id !== data.data.id)]);
     setTemplateName('');
     sileo.success({ title: 'تم حفظ صيغة المكتب' });
   } catch (error) {
     sileo.error({ title: axiosErrorHandler(error) });
   } finally {
     setSavingTemplate(false);
   }
 }
 const customContractName = watch('customContractName');
 const selectedClient = clientOption ? { ...clientOption, clientName: clientOption.label } : undefined;
 const selectedType = useMemo(
 () => contractTypes.find((type) => type.code === selectedContractType),
 [contractTypes, selectedContractType],
 );
 const contextType = selectedType ?? contractTypes.find(type => type.code === displayedTemplate?.contractTypeCode);
 const contextTypeLabel = (selectedContractType === 'other' && customContractName)
   || contextType?.categoryLabel || contextType?.displayNameAr;
 const subject = watch('subject')?.trim();
 const contextRows: Array<[string, string | undefined]> = [['نوع العقد', contextTypeLabel]];
 if (useTemplate && displayedTemplate) contextRows.push(['صيغة المكتب', displayedTemplate.title]);
 if (selectedClient) contextRows.push(['الموكل', selectedClient.clientName]);
 if (subject) contextRows.push(['موضوع العقد', subject]);
 contextRows.push(['الخطوة التالية', nextStageLabel]);
 const preset = rolePresets[selectedContractType] || rolePresets.other;

 useEffect(() => {
 dispatch(fetchContractTypes());

 }, [dispatch]);

 const getContractTypeName = (): string => {
 if (selectedContractType ==='other' && customContractName) return customContractName;
 return selectedType?.displayNameAr ||'';
 };

 const beginSuggestion = () => {
   if (suggestionRequest.current || isGenerating) return;
   const request = new AbortController();
   suggestionRequest.current = request;
   return request;
 };

 const finishSuggestion = () => {
   suggestionRequest.current = null;
   setGeneratingField(null);
   setGeneratingAll(false);
 };

 const callSuggest = async (prompt: string, signal: AbortSignal): Promise<string | null> => {
 try {
 const response = await api.post(API_ROUTES.SEND_CHAT_MESSAGE, {
 message: prompt,
 conversationId: null,
 }, { signal });
 const result = response.data?.data;
 const assistant = result?.messages?.find((m: { role: string }) => m.role ==='assistant');
 return assistant?.content?.trim() || null;
 } catch {
 return null;
 }
 };

 const buildContextPrompt = (fieldKey: string, partyIndex?: number): string => {
 const v = getValues();
 const typeName = getContractTypeName();
 const allParties: { name: string; role: string }[] = [
 { name: selectedClient?.clientName ||'الموكل', role: nonEmpty(v.clientRole) || preset.clientRole },
 ...v.parties.map((p) => ({ name: nonEmpty(p.name) ||'—', role: nonEmpty(p.role) ||'—' })),
 ];
 const partiesSummary = allParties.map((p, i) => `الطرف ${i + 1}: ${p.name} (${p.role})`).join('\n');

 const obligationParty = partyIndex !== undefined ? allParties[partyIndex + 1]
   : fieldKey === 'clientObligations' ? allParties[0] : undefined;
 const fieldInstruction = obligationParty
 ? `${FIELD_PROMPTS.obligations}\nالطرف المطلوب: ${obligationParty.name} (${obligationParty.role})`
 : FIELD_PROMPTS[fieldKey];

 return `أنت مساعد قانوني مصري. ساعدني في صياغة جزء من عقد ${typeName ||'قانوني'}.

السياق الحالي:
- محل العقد: ${nonEmpty(v.subject) ||'—'}
- المقابل المالي: ${nonEmpty(v.financialValue) ||'—'}
- المدة: ${nonEmpty(v.duration) ||'—'}
- تاريخ البداية: ${nonEmpty(v.startDate) ||'—'}
- الأطراف:
${partiesSummary}

المطلوب: ${fieldInstruction}

أعد فقط نص البند المقترح بالعربية بدون تمهيد أو شرح.`;
 };

 const suggestField = async (fieldName: ContractTextField, label: string, trigger: HTMLButtonElement, partyIndex?: number) => {
   const request = beginSuggestion();
   if (!request) return;
   const original = getValues(fieldName);
   const context = suggestionContext(getValues());
   setGeneratingField(fieldName);
   try {
     const fieldKey = partyIndex !== undefined ? 'obligations' : fieldName;
     const suggestion = await callSuggest(buildContextPrompt(fieldKey, partyIndex), request.signal);
     if (request.signal.aborted) return;
     if (!suggestion) {
       sileo.error({ title: 'تعذّر اقتراح البند. أعد المحاولة.' });
     } else if (getValues(fieldName) !== original) {
       sileo.info({ title: 'تم الاحتفاظ بتعديلك على البند.' });
     } else if (suggestionContext(getValues()) !== context) {
       sileo.info({ title: 'بيانات العقد اتغيّرت. اطلب اقتراحًا جديدًا.' });
     } else if (original?.trim()) {
       setProposal({ fieldName, label, original, text: suggestion, context, trigger });
     } else {
       setValue(fieldName, suggestion, { shouldDirty: true });
       sileo.success({ title: 'تم اقتراح البند' });
     }
   } finally {
     if (!request.signal.aborted) finishSuggestion();
   }
 };

 const closeProposal = () => {
   const target = proposal?.trigger;
   setProposal(null);
   if (target) requestAnimationFrame(() => target.focus({ preventScroll: true }));
 };

 const applyProposal = () => {
   if (!proposal) return;
   const { fieldName, original, text, context } = proposal;
   if (getValues(fieldName) === original && suggestionContext(getValues()) === context) {
     setValue(fieldName, text, { shouldDirty: true });
     sileo.success({ title: 'تم استخدام الاقتراح' });
   } else {
     sileo.info({ title: 'بيانات العقد اتغيّرت. اطلب اقتراحًا جديدًا.' });
   }
   closeProposal();
 };

 const handleGenerateAll = async () => {
 const request = beginSuggestion();
 if (!request) return;
 setGeneratingAll(true);
 const v = getValues();
 const context = suggestionContext(v);
 const typeName = getContractTypeName();
 const allParties = [
 { name: selectedClient?.clientName ||'الموكل', role: nonEmpty(v.clientRole) || preset.clientRole },
 ...v.parties.map((p) => ({ name: nonEmpty(p.name) ||'—', role: nonEmpty(p.role) ||'—' })),
 ];
 const partiesSummary = allParties.map((p, i) => `الطرف ${i + 1}: ${p.name} (${p.role})`).join('\n');

 const megaPrompt = `أنت مساعد قانوني مصري. اقترح بنود عقد ${typeName ||'قانوني'} كاملة.

السياق:
- محل العقد: ${nonEmpty(v.subject) ||'—'}
- المقابل المالي: ${nonEmpty(v.financialValue) ||'—'}
- المدة: ${nonEmpty(v.duration) ||'—'}
- تاريخ البداية: ${nonEmpty(v.startDate) ||'—'}
- الأطراف:
${partiesSummary}

أعد JSON صالح فقط بهذا الشكل:
- لا تستخدم Markdown أو \`\`\`json.
- لا تضف أي شرح قبل أو بعد JSON.
- داخل القيم النصية استخدم \\n للفصل بين السطور ولا تضع سطرًا خامًا داخل النص.
{
 "assetDescription":"...",
 "paymentTerms":"...",
 "deliveryTerms":"...",
 "guarantees":"...",
 "terminationTerms":"...",
 "jurisdiction":"...",
 "customClauses":"...",
 "clientObligations":"...التزامات الطرف الأول",
 "partyObligations":["...التزامات الطرف الثاني","...التزامات الطرف الثالث"]
}
كل التزامات في سطور منفصلة بـ \\n.`;

 try {
 const raw = await callSuggest(megaPrompt, request.signal);
 if (request.signal.aborted) return;
 if (!raw) {
 sileo.error({ title:'تعذّر التوليد التلقائي.' });
 return;
 }
 if (suggestionContext(getValues()) !== context) {
 sileo.info({ title: 'بيانات العقد اتغيّرت. اطلب اقتراحًا جديدًا.' });
 return;
 }
 const parsed = parseGeneratedContractSuggestions(raw);
 if (!parsed) throw new Error('Invalid generated contract suggestions');
 let fieldsFilled = 0;
 const fillIfEmpty = (key: ContractTextField, suggestion?: string) => {
   if (!suggestion || nonEmpty(getValues(key))) return;
   setValue(key, suggestion, { shouldDirty: true });
   fieldsFilled++;
 };
 fillIfEmpty('assetDescription', parsed.assetDescription);
 fillIfEmpty('paymentTerms', parsed.paymentTerms);
 fillIfEmpty('deliveryTerms', parsed.deliveryTerms);
 fillIfEmpty('guarantees', parsed.guarantees);
 fillIfEmpty('terminationTerms', parsed.terminationTerms);
 fillIfEmpty('jurisdiction', parsed.jurisdiction);
 fillIfEmpty('customClauses', parsed.customClauses);
 fillIfEmpty('clientObligations', parsed.clientObligations);
 parsed.partyObligations?.slice(0, v.parties.length).forEach((obligations, index) => {
   fillIfEmpty(`parties.${index}.obligations`, obligations);
 });
 if (fieldsFilled) sileo.success({ title: 'تم اقتراح البنود الفارغة' });
 else sileo.info({ title: 'البنود الحالية محفوظة. الاقتراح لم يضف بنودًا جديدة.' });
 } catch {
 sileo.error({ title:'الرد غير صالح. حاول مرة أخرى.' });
 } finally {
 if (!request.signal.aborted) finishSuggestion();
 }
 };

 const onSubmit = async (formData: ContractWizardForm) => {
 if (suggestionRequest.current || submittingDraft.current || isGenerating) return;
 submittingDraft.current = true;
 setSubmissionError(null);
 try {
 const sections = buildContractSections(formData, selectedClient, selectedType?.displayNameAr);
 const details = buildStructuredDetails(sections);
 const dataToSubmit: TCreateLegalContractRequest = {
 clientId: formData.clientId,
 contractTypeCode: formData.contractTypeCode,
 details,
 customClauses: formData.customClauses,
 };

 const resultAction = await dispatch(createLegalContract(dataToSubmit));
 // The contract exists even if the lawyer already left this page, so its draft must not offer a second one.
 if (createLegalContract.fulfilled.match(resultAction)) clearContractDraft(userId);
 if (!wizardMounted.current) return;
 if (createLegalContract.fulfilled.match(resultAction)) {
 releaseUnsaved();
 sileo.success({ title: resultAction.payload.status === 'Generated' ? 'تمت صياغة العقد' : 'تم حفظ طلب الصياغة' });
 navigate(`/legal-contracts/${resultAction.payload.contractId}`, { state: directoryState });
 } else {
 setSubmissionError(typeof resultAction.payload === 'string' && resultAction.payload
   ? resultAction.payload : 'تعذّر صياغة العقد. أعد المحاولة.');
 }
 } catch {
 if (wizardMounted.current) setSubmissionError('تعذّر إنشاء العقد. أعد المحاولة.');
 } finally {
 submittingDraft.current = false;
 }
 };

 const renderSuggestion = (fieldName: ContractTextField, partyIndex?: number) => (label: string) => {
 const isLoading = generatingField === fieldName;
 return (
 <OfficeButton secondary className="office-contract-suggestion" icon={isLoading ? undefined : Sparkles}
   disabled={!selectedContractType || isSuggesting} aria-busy={isLoading}
   aria-label={isLoading ? `جارٍ اقتراح ${label}` : `اقترح ${label}`}
   onClick={event => { void suggestField(fieldName, label, event.currentTarget, partyIndex); }}>
   {isLoading && <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden />}
   {isLoading ? 'جارٍ الاقتراح…' : 'اقتراح'}
 </OfficeButton>
 );
 };

 const goTo=async(target:number)=>{
   if (isGenerating) return;
   if(target<=stage){showStage(target);return;}
   if (suggestionRequest.current) return;
   const reviewSection = target === 3 ? position?.reviewSection : undefined;
   if (useTemplate && !displayedTemplate) {
     sileo.error({title: 'اختر صيغة من المكتب أو ابدأ بعقد فارغ'}); showStage(0, undefined, reviewSection); return;
   }
   if (useTemplate && !appliedTemplate && displayedTemplate) selectTemplate(displayedTemplate);
   if(!await trigger(getValues('contractTypeCode')==='other'?['contractTypeCode','customContractName']:['contractTypeCode'])){showStage(0,'invalid',reviewSection);return;}
   if(target>1 && !await trigger(['clientId','parties'])){showStage(1,'invalid',reviewSection);return;}
   if(target>2 && !await trigger('subject')){showStage(2,'invalid',reviewSection);return;}
   if (!suggestionRequest.current) showStage(target, undefined, reviewSection);
 };
 const reviewSections = stage === 3
   ? buildContractSections(getValues(), selectedClient, selectedType?.displayNameAr)
   : [];

 const submitWizard = (event: React.FormEvent<HTMLFormElement>) => {
   if (stage !== 3) {
     event.preventDefault();
     void goTo(nextStage);
     return;
   }
   void handleSubmit(onSubmit, fields => {
     showStage(fields.contractTypeCode || fields.customContractName ? 0 : fields.clientId || fields.parties ? 1 : 2, 'invalid');
   })(event);
 };

 return (
 <div className="office-page office-reference-frame office-contract-create" dir="rtl">
 <OfficeHeader title="صياغة عقد جديد" trail={<Link to={contractDirectoryPath(directoryState)}>العقود</Link>}/>
 {restoredDraft && <p className="mb-5 app-text-subtle" role="status">
   استُعيدت مسودة العقد التي بدأتها. <button type="button" className="office-link" disabled={isGenerating} onClick={() => {
     clearContractDraft(userId);
     onRestart();
   }}>حذف المسودة وبدء عقد جديد</button>
 </p>}
 {error && error !== submissionError && (
 <div className="mb-5 rounded-xl border border-[var(--danger-color)]/20 bg-[var(--danger-soft)] p-4 text-sm text-[var(--danger-text)]">
 {error}
 </div>
 )}

 <div className="office-split office-contract-split"><form ref={wizardRef} data-stage={stage} onSubmit={submitWizard} className="office-panel office-contract-wizard office-reference-fields office-reference-steps" noValidate>
 <OfficeSteps labels={stages} active={stage} onChange={i=>void goTo(i)}/>
 <label className="office-contract-step-picker">
   <span>المرحلة {(stage + 1).toLocaleString('ar-EG')} من {stages.length.toLocaleString('ar-EG')}</span>
   <select aria-label="مراحل صياغة العقد" value={stage} disabled={isGenerating}
     onChange={event => void goTo(Number(event.target.value))}>
     {stages.map((label, index) => <option key={label} value={index}
       disabled={index > stage && (generatingAll || Boolean(generatingField))}>{label}</option>)}
   </select>
 </label>
 <motion.div
 initial={{ opacity: 0, y: 16 }}
 animate={{ opacity: 1, y: 0 }}
 className="space-y-5"
 >
 <section hidden={stage!==0} className="office-template-start">
   <h2 tabIndex={-1} data-stage-heading>كيف تريد أن تبدأ؟</h2>
   <fieldset className="office-template-choice">
     <legend className="sr-only">طريقة بدء العقد</legend>
     <label>
       <input className="sr-only" type="radio" name="contractStart" checked={useTemplate} onChange={() => {
         setUseTemplate(true);
         if (displayedTemplate) selectTemplate(displayedTemplate);
       }} />
       <span className="office-template-choice-mark" aria-hidden>{useTemplate ? '◉' : '○'}</span>من صيغ المكتب
     </label>
     <label>
       <input className="sr-only" type="radio" name="contractStart" checked={!useTemplate} onChange={() => {
         syncTemplateClauses('');
         setUseTemplate(false);
       }} />
       <span className="office-template-choice-mark" aria-hidden>{!useTemplate ? '◉' : '○'}</span>عقد فارغ
     </label>
   </fieldset>
   {useTemplate && <div className="office-template-fields">
     {templatesLoading ? <OfficePlaceholder variant="line" label="جارٍ تحميل صيغ المكتب…" /> : templatesFailed ?
       <button className="office-link" type="button" onClick={retryTemplates}>تعذّر تحميل الصيغ. إعادة المحاولة</button> :
       <label className="office-field"><span id={templateLabelId}>الصيغة المختارة</span>
         <select ref={templateSelectRef} aria-labelledby={templateLabelId} value={displayedTemplate?.id ?? ''} onChange={event => {
           const template = templates.find(item => item.id === event.target.value);
           if (template) selectTemplate(template);
         }}>
           {!displayedTemplate && <option value="" disabled>{templates.length ? 'اختر صيغة من المكتب' : 'لا توجد صيغ محفوظة'}</option>}
           {templates.map(item => <option key={item.id} value={item.id}>{favorites.has(item.id) && '★ '}{item.id === '00000000-0000-0000-0000-000000000000' ? item.title.replace(/^صيغة /, 'عقد ') : item.title}</option>)}
         </select>
       </label>}
     {displayedTemplate && includedClauses.length > 0 && <div className="office-field"><b>البنود المضمّنة</b>
       <ul className="office-field-preview" role="list" aria-label="البنود المضمّنة">
         {includedClauses.map((clause, index) => (
           <li className="office-template-clause" key={index}>
             {index > 0 && <span className="office-template-clause-divider" aria-hidden>{'　·　'}</span>}
             {clause}
           </li>
         ))}
       </ul>
     </div>}
   </div>}
   <div className="office-contract-fields">
     {!useTemplate && (
       <div className="office-template-fields">
         <Controller
           name="contractTypeCode"
           control={control}
           rules={{ required: 'يرجى اختيار نوع العقد' }}
           render={({ field, fieldState }) => (
             <div className="office-field office-contract-field">
               <label htmlFor={contractTypeId}>نوع العقد</label>
               <select
                 {...field}
                 id={contractTypeId}
                 disabled={isLoadingTypes || !contractTypes.length}
                 aria-invalid={fieldState.invalid}
                 aria-describedby={fieldState.error || selectedType?.description ? `${contractTypeId}-hint` : undefined}
                 onChange={event => changeContractType(event.target.value)}
               >
                 <option value="" disabled>
                   اختر نوع العقد
                 </option>
                 {contractTypes.map(type => <option key={type.code} value={type.code}>{type.displayNameAr}</option>)}
               </select>
               {fieldState.error ? (
                 <span id={`${contractTypeId}-hint`} role="alert">{fieldState.error.message}</span>
               ) : selectedType?.description && (
                 <span id={`${contractTypeId}-hint`} className="office-contract-field-hint">{selectedType.description}</span>
               )}
             </div>
           )}
         />
         {!isLoadingTypes && !contractTypes.length && (
           <button className="office-link" type="button" onClick={() => void dispatch(fetchContractTypes())}>
             إعادة تحميل أنواع العقود
           </button>
         )}
       </div>
     )}

 {displayedContractType === 'other' && (
   <ContractField label="اسم العقد المخصص" registration={register('customContractName', {
     validate: value => Boolean(nonEmpty(value)) || 'يرجى كتابة نوع العقد',
   })}
     placeholder="مثال: اتفاقية سرية، عقد ترخيص، عقد إدارة" error={errors.customContractName?.message} />
 )}</div></section>

 {(stage === 1 || stage === 2) && <p className="app-text-subtle">اقتراح البنود يستخدم رصيد المحادثة. أول ٥ ردود ناجحة مجانية، ثم نقطة لكل رد ناجح.</p>}
 <section hidden={stage !== 1} className="office-contract-stage">
   <h2 tabIndex={-1} data-stage-heading><UsersRound size={19} aria-hidden /> الأطراف ونوع العقد</h2>
   <div className="office-contract-stage-fields">
     <Controller name="clientId" control={control} rules={{ required: 'يرجى اختيار الموكل' }}
       render={({ field }) => (
         <OfficeRecordPicker resource="Client" name={field.name} label="الموكل المسجل (الطرف الأول)" value={clientOption}
           onChange={option => { setClientOption(option); field.onChange(option?.id ?? ''); }} error={errors.clientId?.message} />
       )} />
     <ContractField label="صفة الموكل في العقد" registration={register('clientRole')} placeholder={preset.clientRole} />
   </div>
   <ContractField label="التزامات الطرف الأول (الموكل)" registration={register('clientObligations')}
     placeholder="كل التزام في سطر مستقل إن أمكن" rows={3} action={renderSuggestion('clientObligations')} />

   <div className="office-contract-party-heading">
     <h3>الأطراف الأخرى</h3>
     <OfficeButton secondary icon={Plus} disabled={Boolean(generatingField) || generatingAll}
       onClick={() => appendParty({ name: '', role: '', nationalId: '', address: '', obligations: '' })}>
       إضافة طرف
     </OfficeButton>
   </div>
   {partyFields.map((party, index) => (
     <div key={party.id} className="office-contract-party">
       <div className="office-contract-party-heading">
         <h3>الطرف {index + 2}</h3>
         {partyFields.length > 1 && (
           <OfficeButton secondary aria-label={`حذف الطرف ${index + 2}`} icon={Trash2}
             className="office-contract-party-remove" disabled={Boolean(generatingField) || generatingAll}
             onClick={() => removeParty(index)} />
         )}
       </div>
       <div className="office-contract-stage-fields">
         <ContractField label={`اسم الطرف ${index + 2}`} registration={register(`parties.${index}.name`, {
           validate: value => Boolean(nonEmpty(value)) || 'الاسم مطلوب',
         })}
           placeholder="اسم الشخص أو الشركة" error={errors.parties?.[index]?.name?.message} />
         <ContractField label="الصفة" registration={register(`parties.${index}.role`)} placeholder={preset.counterpartyRole} />
         <ContractField label="رقم قومي/سجل" registration={register(`parties.${index}.nationalId`)} placeholder="اختياري" />
         <ContractField label="العنوان" registration={register(`parties.${index}.address`)} placeholder="اختياري" />
       </div>
       <ContractField label={`التزامات الطرف ${index + 2}`} registration={register(`parties.${index}.obligations`)}
         placeholder="كل التزام في سطر مستقل إن أمكن" rows={3} action={renderSuggestion(`parties.${index}.obligations`, index)} />
     </div>
   ))}
 </section>

 <section hidden={stage !== 2} className="office-contract-stage">
   <h2 tabIndex={-1} data-stage-heading><FileText size={19} aria-hidden /> محل العقد</h2>
   <div className="office-contract-stage-fields">
     <ContractField label="موضوع العقد" registration={register('subject', {
       validate: value => {
         const subject = nonEmpty(value);
         if (!subject) return 'محل العقد مطلوب';
         return subject.length >= 10 || 'اكتب وصفًا أوضح لمحل العقد';
       },
     })} placeholder={preset.subjectPlaceholder} rows={3} error={errors.subject?.message} />
     <ContractField label="وصف العين/الخدمة/المبيع" registration={register('assetDescription')}
       placeholder="الموقع، الحدود، رقم الوحدة، مواصفات السيارة، نطاق الخدمة..." rows={3} action={renderSuggestion('assetDescription')} />
   </div>
 </section>

 <section hidden={stage !== 2} className="office-contract-stage">
   <h2><Landmark size={19} aria-hidden /> القيمة والمدة والتنفيذ</h2>
   <div className="office-contract-stage-fields">
     <ContractField label="المقابل المالي" registration={register('financialValue')}
       placeholder="مثال: 5000 جنيه شهريًا" action={renderSuggestion('financialValue')} />
     <ContractField label="طريقة السداد" registration={register('paymentTerms')}
       placeholder="دفعة مقدمة، أقساط، تحويل بنكي..." action={renderSuggestion('paymentTerms')} />
     <ContractField label="مدة العقد" registration={register('duration')}
       placeholder="سنة، 6 أشهر، حتى إتمام العمل..." action={renderSuggestion('duration')} />
     <ContractField label="تاريخ البداية" registration={register('startDate')} placeholder="مثال: 2026/05/01" />
     <ContractField label="التسليم أو بدء التنفيذ" registration={register('deliveryTerms')}
       placeholder="ميعاد التسليم، حالة العين، محضر استلام..." rows={2} action={renderSuggestion('deliveryTerms')} />
     <ContractField label="عدد النسخ" registration={register('copiesCount')} placeholder="2" />
   </div>
 </section>

 <section hidden={stage !== 2} className="office-contract-stage">
   <h2><ListChecks size={19} aria-hidden /> الالتزامات والبنود الخاصة</h2>
   <div className="office-contract-stage-fields">
     <ContractField label="ضمانات أو شرط جزائي" registration={register('guarantees')}
       placeholder="مبلغ الشرط الجزائي، ضمان العيوب، كفالة..." rows={2} action={renderSuggestion('guarantees')} />
     <ContractField label="الفسخ والإنهاء" registration={register('terminationTerms')}
       placeholder="متى يفسخ العقد، إنذار مسبق، آثار الفسخ..." rows={2} action={renderSuggestion('terminationTerms')} />
     <ContractField label="المحكمة المختصة/فض النزاع" registration={register('jurisdiction')}
       placeholder="مثال: محاكم القاهرة الجديدة" action={renderSuggestion('jurisdiction')} />
     <ContractField label="بنود خاصة حرفية" registration={register('customClauses')} maxLength={3000}
       placeholder="بنود تريد إدراجها بنفس معناها داخل العقد" rows={2} action={renderSuggestion('customClauses')} />
     <ContractField label="ملاحظات للمحرر" registration={register('notes')}
       placeholder="أي تنبيه مهم للصياغة أو بيانات ناقصة" rows={2} />
   </div>
 </section>

 {stage === 2 && <OfficeButton secondary onClick={handleGenerateAll} disabled={generatingAll || !selectedContractType || !!generatingField} icon={Wand2}>اقترح كل البنود تلقائيًا</OfficeButton>}
 {stage === 3 && (
   <section className="office-contract-stage office-contract-review">
     <h2 tabIndex={-1} data-stage-heading>مراجعة بيانات العقد</h2>
     {reviewSections.map(({ title, stage: editStage, editField, partyIndex, fields }) => {
       const sectionKey = partyIndex === undefined ? editField ?? title : partyFields[partyIndex]?.id ?? title;
       return <section key={sectionKey}>
         <div className="office-contract-party-heading">
           <h3>{title}</h3>
           <button type="button" className="office-link" aria-label={`تعديل ${title}`} data-review-edit={sectionKey}
             disabled={isGenerating} onClick={() => showStage(editStage, editField, sectionKey)}>تعديل</button>
         </div>
         <dl>
           {fields.filter(field => field.value || field.draftFallback).map(({ label, value }, index) => (
             <div key={label ?? index}>
               <dt className={label ? undefined : 'sr-only'}>{label || title}</dt>
               <dd dir="auto">{value || 'غير محدد'}</dd>
             </div>
           ))}
         </dl>
       </section>;
     })}
     {customClauses.trim() && (
       <section>
         <div className="office-contract-party-heading">
           <h3>البنود الخاصة</h3>
           <button type="button" className="office-link" data-review-edit="customClauses" disabled={isGenerating}
             onClick={() => showStage(2, 'customClauses', 'customClauses')}>تعديل البنود الخاصة</button>
         </div>
         <p>{customClauses}</p>
       </section>
     )}
   </section>
 )}
 {stage === 2 && <section className="office-save-template">
   <h3>حفظ البنود كصيغة للمكتب <small>اختياري</small></h3>
   <div className="office-field"><label htmlFor="save-template-name">اسم الصيغة</label>
     <input id="save-template-name" value={templateName} maxLength={160} onChange={event => setTemplateName(event.target.value)}/>
   </div>
   <OfficeButton secondary disabled={!templateName.trim() || !watch('customClauses')?.trim() || savingTemplate}
     onClick={() => void saveTemplate()}>{savingTemplate ? 'جارٍ الحفظ…' : 'حفظ الصيغة'}</OfficeButton>
 </section>}
 <div className="office-wizard-actions">
   {stage === 3 && submissionError && <ContractDraftError message={submissionError} />}
   {stage === 3 && <ContractCost />}
   {stage < 3 ? <OfficeButton key="next" icon={ArrowLeft} onClick={() => {
     if (suggestionRequest.current) {
       suggestionRequest.current.abort();
       finishSuggestion();
     }
     void goTo(nextStage);
   }}>
       {isSuggesting ? 'متابعة بدون الاقتراح' : isEditingFromReview ? 'العودة إلى المراجعة' : `متابعة إلى ${stages[nextStage]}`}
     </OfficeButton> :
     <OfficeButton key="draft" icon={Sparkles} type="submit" disabled={isGenerating}>{isGenerating ? 'جارٍ الصياغة…' : 'صياغة العقد الآن'}</OfficeButton>}
   {stage > 0 && <OfficeButton secondary disabled={isGenerating} onClick={() => showStage(stage - 1)}>رجوع</OfficeButton>}
   {isSuggesting && <span className="app-text-subtle" role="status">جارٍ اقتراح البنود…</span>}
 </div>
 </motion.div>
 </form><OfficeContext title="العقد الجديد" icon={FileSignature} rows={contextRows}/></div>
 {proposal && <FormModal isOpen onClose={closeProposal} appearance="office" className="office-contract-proposal"
   title="مراجعة الاقتراح" subtitle={proposal.label}>
   <div className="office-save-facts office-reference-fields" dir="rtl">
     <div className="office-field">
       <b>النص الحالي</b>
       <p className="office-field-preview whitespace-pre-wrap" dir="auto">{proposal.original}</p>
     </div>
     <div className="office-field">
       <b>النص المقترح</b>
       <p className="office-field-preview whitespace-pre-wrap" dir="auto">{proposal.text}</p>
     </div>
     <div className="office-save-actions">
       <OfficeButton onClick={applyProposal}>استخدام الاقتراح</OfficeButton>
       <OfficeButton secondary onClick={closeProposal} autoFocus>الاحتفاظ بالنص الحالي</OfficeButton>
     </div>
   </div>
 </FormModal>}
 </div>
 );
};

const AddNewContractsForm = () => {
  const [attempt, setAttempt] = useState(0);
  return <ContractWizard key={attempt} onRestart={() => setAttempt(count => count + 1)} />;
};

export default AddNewContractsForm;
