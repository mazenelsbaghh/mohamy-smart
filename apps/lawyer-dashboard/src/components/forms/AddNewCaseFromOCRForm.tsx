import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { reviewedCaseDocuments } from '../../redux/ocr/reviewedCaseDocuments';
import './AddNewCaseFromOCRForm.css';
import { ArrowLeft } from 'lucide-react';
import { OfficeButton, OfficeSearch } from '../office/OfficeUI';
import { OfficeMultiSelect } from '../office/OfficeMultiSelect';
import { OfficeRecordPages } from './OfficeRecordPicker';
import { Autocomplete, AutocompleteItem, SelectItem, Textarea } from"@heroui/react";
import { CustomInput } from'@mohamy/shared-ui';
import { useForm, Controller, type SubmitHandler } from"react-hook-form";
import { addNewCaseFromOCRSchema, type addNewCaseFromOCRType } from"../../validations/AddNewCaseFromOCRSchema";
import { zodResolver } from"@hookform/resolvers/zod";
import { useAppDispatch, useAppSelector } from"../../hooks/reduxHooks";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from"react";
import { sileo } from"sileo";
import thunkAddNewCase from"../../redux/cases/thunk/thunkAddNewCase";
import thunkAddNewClient from"../../redux/clients/thunk/thunkAddNewClient";
import { useOfficeRecords } from '../../hooks/useOfficeRecords';
import thunkGetAllCaseType from"../../redux/caseType/thunk/thunkGetAllCaseType";
import { normalizePaginatedCases, type TCase } from "../../redux/cases/casesSlice";
import api from "../../APIs/api";
import { axiosErrorHandler } from "@mohamy/shared-api";
import { normalizeCaseSearchQueryForApi } from "../../pages/cases/caseSearch";
import { describeSimilarCases } from '../../pages/cases/casePickerLabels';
import { caseFilePath } from '../../pages/cases/caseFileNavigation';
import { fetchInternalRegulations } from"../../redux/internalRegulations/internalRegulationsSlice";
import { clearOcrSession, setManualText, setOcrAppendCaseSelection, setOcrAppendDraft } from"../../redux/ocr/ocrSlice";
import { useNavigate } from"react-router-dom";
import FormModal from '../ui/form/FormModal';
import ConfirmDialog from '../common/ConfirmDialog';
import { useUnsavedWork } from '../../hooks/useUnsavedWork';
import { normalizeDigits } from"@mohamy/shared-utils";
import type { TClient } from"../../types/types";

type Props = {
 useExtractedData: boolean;
 onClose: () => void;
 manualPreparation?: {
   text: string;
   label: string;
   loading: boolean;
   checking: boolean;
   error?: ReactNode;
   onChange: (text: string) => void;
   onPrepare: () => void;
 };
};

type CaseParty = addNewCaseFromOCRType['defendingParty'];

const newClientFields = [
  'newClientPhone', 'newClientEmail', 'newClientNationalId',
  'newClientGovernorate', 'newClientAddress', 'newClientNotes',
] as const;
const partyFields = ['clientName', 'opponentName', 'powerOfAttorneyId', ...newClientFields] as const;

type PartyDraft = {
  fields: Array<[typeof partyFields[number], string]>;
  selectedClient: TClient | null;
  clientSearch: string;
  matches: TClient[];
};

const AddNewCaseFromOCRForm = ({ onClose, useExtractedData, manualPreparation }: Props) => {
 const dispatch = useAppDispatch();
 const navigate = useNavigate();
 const manualFactsId = useId();
 const { user } = useAppSelector((state) => state.auth);
 const lawyerId = user?.profileId;
 const generatedCase = useAppSelector((state) => useExtractedData ? state.ocr.generatedCase : null);

 const ocrResults = useAppSelector(state => state.ocr.ocrResults);
 const sourceDocuments = useMemo(() => useExtractedData ? reviewedCaseDocuments(ocrResults) : undefined, [ocrResults, useExtractedData]);
 const attachedSources = sourceDocuments?.length ? (
   <ul>{sourceDocuments.map((document, index) => (
     <li key={index}>
       {document.title}
       {document.pageNumber && ` · صفحة ${document.pageNumber.toLocaleString('ar-EG')}`}
     </li>
   ))}</ul>
 ) : null;
 const { caseType } = useAppSelector((state) => state.caseType);
 const [choices, setChoices] = useState<TCase[]>([]);
 const [lookupStatus, setLookupStatus] = useState<'pending' | 'ready' | 'failed'>('pending');
 const [lookupAttempt, setLookupAttempt] = useState(0);
 const [saveDestination, setSaveDestination] = useState<'existing' | 'new'>(generatedCase?.facts?.trim() ? 'existing' : 'new');
 const [reviewingAppend, setReviewingAppend] = useState(false);
 const appendDrafts = useAppSelector(state => state.ocr.appendDrafts);
 const appendCaseSelection = useAppSelector(state => useExtractedData ? state.ocr.appendCaseSelection : undefined);
 const [appendError, setAppendError] = useState<string | null>(null);
 const modalStage = useRef<HTMLDivElement>(null);
 const appendReviewHeading = useRef<HTMLHeadingElement>(null);
 const selectedDestinationInput = useRef<HTMLInputElement>(null);
 const caseMatchesRef = useRef<HTMLDivElement>(null);
 const returningToDestination = useRef(false);
 const [dialogElement, setDialogElement] = useState<HTMLElement>();
 const bindModalStage = useCallback((stage: HTMLDivElement | null) => {
   modalStage.current = stage;
   if (stage) setDialogElement(stage.closest<HTMLElement>('[role="dialog"]') ?? undefined);
 }, []);
 const { regulations: internalRegulations } = useAppSelector((state) => state.internalRegulations);

 useEffect(() => {
 if (caseType.length === 0) {
 dispatch(thunkGetAllCaseType());
 }
 }, [dispatch, caseType.length]);

 useEffect(() => {
 if (internalRegulations.length === 0) {
 dispatch(fetchInternalRegulations({ page: 1, pageSize: 200 }));
 }
 }, [dispatch, internalRegulations.length]);

 type FormStep ='case-select' |'defending' |'client-match' |'form' |'review';
 const [step, setStep] = useState<FormStep>(generatedCase ? 'case-select' : 'defending');
 const [isAppending, setIsAppending] = useState(false);
 const [caseSearch, setCaseSearch] = useState(appendCaseSelection?.search ?? '');
 const [caseLookupPage, setCaseLookupPage] = useState(appendCaseSelection?.page ?? 1);
 const [caseLookupPages, setCaseLookupPages] = useState(1);
 const selectedExistingCase = appendCaseSelection
   ? choices.find(item => String(item.id) === appendCaseSelection.caseId)
   : undefined;
 const [similarClients, setSimilarClients] = useState<TClient[]>([]);
 const activeParty = useRef<CaseParty | null>(null);
 const partyDrafts = useRef<Partial<Record<CaseParty, PartyDraft>>>({});
 const [selectedClient, setSelectedClient] = useState<TClient | null>(null);
 const [autocompleteInputValue, setAutocompleteInputValue] = useState("");
 const { items: clients } = useOfficeRecords<TClient>('Client', autocompleteInputValue, 1, 25, step === 'form');
 const clientOptions = selectedClient && autocompleteInputValue === selectedClient.clientName
   && !clients.some(client => client.id === selectedClient.id)
   ? [selectedClient, ...clients] : clients;
 const [checkingClients, setCheckingClients] = useState(false);
 const [noCaseNumber, setNoCaseNumber] = useState(false);
 const [noCourt, setNoCourt] = useState(false);
 const [submitError, setSubmitError] = useState<string | null>(null);

 useEffect(() => {
   const stage = modalStage.current;
   stage?.closest('.office-modal-body')?.scrollTo({ top: 0 });
   if (reviewingAppend && appendReviewHeading.current) {
     appendReviewHeading.current.focus({ preventScroll: true });
     return;
   }
   if (returningToDestination.current) {
     returningToDestination.current = false;
     selectedDestinationInput.current?.focus();
     return;
   }
   if (stage && document.activeElement === document.body) stage.focus({ preventScroll: true });
 }, [step, reviewingAppend]);

 const { register, handleSubmit, control, formState: { errors, isSubmitting }, setValue, watch, getValues, clearErrors, trigger } = useForm<addNewCaseFromOCRType>({
 mode:'onChange',
 resolver: zodResolver(addNewCaseFromOCRSchema),
 defaultValues: {
 caseTitle:"",
 caseNumber:"",
 caseTypes: [],
 court:"",
 clientName:"",
 newClientPhone:"",
 newClientEmail:"",
 newClientNationalId:"",
 newClientGovernorate:"",
 newClientAddress:"",
 newClientNotes:"",
 opponentName:"",
 defendingParty:"client",
 caseDescription:"",
 caseFacts: manualPreparation?.text ?? "",
 legalRequests:"",
 internalRegulationIds: [],
 powerOfAttorneyId:"",
 }
 });

 const watched = watch();
 const sourceClient = generatedCase?.clientName || '';
 const sourceOpponent = generatedCase?.opponentName || generatedCase?.apponentName || '';
 const representsOpponent = watched.defendingParty === 'opponent';
 const sourceClientName = representsOpponent ? sourceOpponent : sourceClient;

 useEffect(() => {
 if (step !== 'case-select' || saveDestination !== 'existing' || !lawyerId) return;
 const controller = new AbortController();
 setLookupStatus('pending');
 const timer = window.setTimeout(async () => {
   try {
     const response = await api.get('/Case', { signal: controller.signal, params: {
       lawyerId, pageNumber: caseLookupPage, pageSize: 25, isActive: true,
       searchQuery: normalizeCaseSearchQueryForApi(caseSearch),
     } });
     if (!controller.signal.aborted) {
       const { cases: matchingCases, totalPages } = normalizePaginatedCases(response.data.data);
       const lastPage = Math.max(1, totalPages);
       setCaseLookupPages(lastPage);
       if (caseLookupPage > lastPage) {
         setCaseLookupPage(lastPage);
         return;
       }
       setChoices(matchingCases);
       setLookupStatus('ready');
     }
   } catch {
     if (!controller.signal.aborted) setLookupStatus('failed');
   }
 }, caseSearch && caseLookupPage === 1 ? 250 : 0);
 return () => { window.clearTimeout(timer); controller.abort(); };
 }, [step, saveDestination, lawyerId, caseSearch, caseLookupPage, lookupAttempt]);

 useEffect(() => {
 if (generatedCase) {
 setValue("caseTitle", generatedCase.title ||"");
 setValue("caseNumber", normalizeDigits(generatedCase.number ||""));
 const matchedIds: number[] = (generatedCase as unknown as { caseTypeIds?: number[] }).caseTypeIds ?? generatedCase.CaseTypeIds ?? [];
 if (matchedIds.length) {
 setValue("caseTypes", matchedIds.map(String));
 }
 setValue("court", generatedCase.court ||"");
 setValue("clientName", generatedCase.clientName ||"");
 setValue("opponentName", generatedCase.opponentName || generatedCase.apponentName ||"");
 setValue("caseDescription", generatedCase.description ||"");
 setValue("caseFacts", generatedCase.facts ||"");
 setValue("legalRequests", generatedCase.legalClaims ||"");
 }
 }, [generatedCase, setValue]);

 // Extracted values and the prepared text are kept outside this dialog. Anything else would be lost with it.
 const hasTypedData = () => {
   const values = getValues();
   const extracted = [
     [values.caseTitle, generatedCase?.title],
     [values.caseNumber, normalizeDigits(generatedCase?.number || '')],
     [values.court, generatedCase?.court],
     [values.caseDescription, generatedCase?.description],
     [values.caseFacts, generatedCase ? generatedCase.facts : manualPreparation?.text],
     [values.legalRequests, generatedCase?.legalClaims],
   ];
   const extractedTypes = (generatedCase as unknown as { caseTypeIds?: number[] } | null)?.caseTypeIds ?? generatedCase?.CaseTypeIds ?? [];
   const partyValues = [
     ...partyFields.map(field => values[field]),
     ...Object.values(partyDrafts.current).flatMap(draft => draft.fields.map(([, value]) => value)),
   ];
   return extracted.some(([value, source]) => (value || '') !== (source || ''))
     || (values.caseTypes ?? []).join() !== extractedTypes.join()
     || Boolean(values.internalRegulationIds?.length)
     || partyValues.some(value => value && value !== sourceClient && value !== sourceOpponent);
 };
 const [confirmingClose, setConfirmingClose] = useState(false);
 const releaseUnsaved = useUnsavedWork(hasTypedData, 'بيانات القضية التي كتبتها لم تُحفظ بعد. إذا غادرت الصفحة الآن ستفقدها.');
 const requestClose = () => {
   if (hasTypedData()) setConfirmingClose(true);
   else onClose();
 };

 const clearNewClientFields = () => {
   newClientFields.forEach(field => setValue(field, ''));
   clearErrors([...newClientFields]);
 };

 const selectExistingClient = (client: TClient) => {
   clearNewClientFields();
   setSelectedClient(client);
   setValue('clientName', client.clientName, { shouldValidate: true });
   setAutocompleteInputValue(client.clientName);
 };

 const handleClientSelect = (clientId: string | null) => {
   const client = clients.find(candidate => candidate.id === clientId);
   if (client) selectExistingClient(client);
 };

 const handleNewClientMode = () => {
   setSelectedClient(null);
   setAutocompleteInputValue('');
   setValue('clientName', '');
   clearNewClientFields();
 };

 const openPartyDraft = (party: CaseParty, draft: PartyDraft) => {
   if (activeParty.current) {
     partyDrafts.current[activeParty.current] = {
       fields: partyFields.map(field => [field, getValues(field) ?? '']),
       selectedClient,
       clientSearch: autocompleteInputValue,
       matches: similarClients,
     };
   }
   activeParty.current = party;
   draft.fields.forEach(([field, value]) => setValue(field, value));
   clearErrors([...partyFields]);
   setSelectedClient(draft.selectedClient);
   setAutocompleteInputValue(draft.clientSearch);
   setSimilarClients(draft.matches);
   setStep(draft.matches.length ? 'client-match' : 'form');
 };

 const continueFromParty = async () => {
   const party = getValues('defendingParty');
   if (party === activeParty.current) {
     setStep(similarClients.length ? 'client-match' : 'form');
     return;
   }

   const savedDraft = partyDrafts.current[party];
   if (savedDraft) {
     openPartyDraft(party, savedDraft);
     return;
   }

   const matches = sourceClientName.trim() ? await findSimilarClients() : [];
   if (!matches) return;
   openPartyDraft(party, {
     fields: [
       ['clientName', sourceClientName],
       ['opponentName', representsOpponent ? sourceClient : sourceOpponent],
       ['powerOfAttorneyId', ''],
       ...newClientFields.map((field): [typeof field, string] => [field, '']),
     ],
     selectedClient: null,
     clientSearch: sourceClientName,
     matches,
   });
 };

 const findSimilarClients = async (): Promise<TClient[] | undefined> => {
   setCheckingClients(true);
   try {
     const response = await api.get('/Client', { params: { searchQuery: sourceClientName, pageNumber: 1, pageSize: 25 } });
     return response.data.data.items;
   } catch {
     sileo.error({ title: 'تعذّر البحث عن الموكل. أعد المحاولة قبل إنشاء ملف جديد.' });
   } finally {
     setCheckingClients(false);
   }
 };

 const onSubmit: SubmitHandler<addNewCaseFromOCRType> = async (data) => {
 setSubmitError(null);

 if (step !=='review') {
 const valid = await trigger();
 if (!valid) {
 setSubmitError('تعذرت مراجعة البيانات. صحح الحقول الموضحة ثم حاول مرة أخرى.');
 return;
 }
 setStep('review');
 return;
 }

 const valid = await trigger();
 if (!valid) {
 setSubmitError('تعذر إنشاء القضية لأن بعض البيانات غير صحيحة. راجع الحقول الموضحة.');
 setStep('form');
 return;
 }

 if (!user) {
 setSubmitError('تعذر التحقق من حسابك. سجل الدخول مرة أخرى ثم أعد المحاولة.');
 return;
 }

 const toastId = sileo.show({ type:"loading", title:'جاري إنشاء القضية' });
 try {
 let finalClientId ='';
 let isExisted = false;

 if (selectedClient) {
 finalClientId = selectedClient.id;
 isExisted = true;
 } else {
 const newClientPhone = normalizeDigits(data.newClientPhone ??'').trim();
 if (newClientPhone) {
 const newClient = await dispatch(thunkAddNewClient({
 clientName: data.clientName,
 phoneNumber: newClientPhone,
 email: data.newClientEmail || undefined,
 nationalId: data.newClientNationalId || undefined,
 governorate: data.newClientGovernorate || undefined,
 address: data.newClientAddress || undefined,
 notes: data.newClientNotes || undefined,
 })).unwrap();
 if (newClient?.id) {
 finalClientId = newClient.id;
 isExisted = true;
 // Keep the newly-created client selected if case creation fails. A retry must
 // reuse it instead of creating duplicate client records.
 setSelectedClient(newClient);
 }
 }
 }

 const finalData = {
 caseTitle: data.caseTitle,
  caseNumber: data.caseNumber,
 CaseTypeIds: data.caseTypes.map(Number),
 court: data.court,
 clientName: data.clientName,
 opponentName: data.opponentName ??"",
 // The party chosen in the source document is saved as the case's client.
 defendingParty: 'client',
 caseDescription: data.caseDescription,
 caseFacts: data.caseFacts,
 legalRequests: data.legalRequests,
 IsExistedClient: isExisted,
 clientId: finalClientId,
 PowerOfAttorneyId: data.powerOfAttorneyId ? data.powerOfAttorneyId : undefined,
 internalRegulationIds: data.internalRegulationIds ?? [],
 };
 const newCase = await dispatch(thunkAddNewCase({ ...finalData, sourceDocuments })).unwrap();
 sileo.success({ title:'تم إنشاء القضية بنجاح. يمكنك بدء التحليل الآن.' });
 if (useExtractedData) dispatch(clearOcrSession());
 else if (manualPreparation?.text) dispatch(setManualText(''));
 releaseUnsaved();
 onClose();
 if (newCase && (newCase.id || newCase.Id)) {
 navigate(`/cases/${newCase.id || newCase.Id}`);
 }
 } catch (error: unknown) {
 const message = typeof error ==='string'
 ? error
 :'تعذّر إنشاء القضية. تحقق من البيانات وأعد المحاولة.';
 setSubmitError(message);
 sileo.error({ title: message });
 } finally {
 sileo.dismiss(toastId);
 }
 };

 const selectedCaseTypeLabels = (watched.caseTypes ?? [])
 .map(id => caseType.find(ct => String(ct.id) === id)?.title || id);

 const clientLabel = 'اسم الموكل';
 const opponentLabel = 'اسم الخصم';

 const dropdownClass = {
 popoverContent:"app-surface border app-border rounded-xl shadow-lg",
 listbox:"p-1",
 };
 const autocompleteClass = {
 base:"w-full",
 listboxWrapper:"max-h-[220px]",
 input:"text-[var(--title-color)]",
 selectorButton:"app-text-muted",
 ...dropdownClass,
 };
 const selectClass = {
 value:"text-[var(--title-color)]",
 listbox: dropdownClass.listbox,
 };

 const returnToDestination = () => {
   returningToDestination.current = true;
   setReviewingAppend(false);
   setStep('case-select');
 };

 const showModal = (title: string, content: ReactNode, choosingDestination = false) => (
   <>
   <FormModal isOpen onClose={requestClose} appearance="office" size="4xl" title={title}
     isDismissable={!isAppending && !isSubmitting && !checkingClients && !manualPreparation?.loading}
     backdropClassName={choosingDestination
       ? 'office-save-destination-backdrop office-save-options-backdrop'
       : 'office-save-destination-backdrop'}
     className={choosingDestination ? 'office-save-destination-dialog' : 'office-case-entry-dialog'}>
     <div ref={bindModalStage} tabIndex={-1}>{content}</div>
   </FormModal>
   <ConfirmDialog isOpen={confirmingClose} onClose={() => setConfirmingClose(false)} onConfirm={onClose}
     title="إغلاق بدون حفظ؟" description="بيانات القضية التي كتبتها لم تُحفظ بعد. إذا أغلقت النافذة الآن ستفقدها."
     confirmText="إغلاق بدون حفظ" cancelText="متابعة الكتابة" danger />
   </>
 );

 if (step ==='case-select') {
 const caseDescriptions = describeSimilarCases(choices.map(item => ({
   ...item,
   label: [item.number, item.title].filter(Boolean).join(' · '),
   caption: item.court || item.clientName,
 })));
 const ocrFacts = generatedCase?.facts?.trim() || '';
 const caseId = selectedExistingCase ? String(selectedExistingCase.id) : '';
 const factsToAppend = Object.hasOwn(appendDrafts, caseId) ? appendDrafts[caseId] : ocrFacts;
 const destinationAction = saveDestination === 'existing'
   ? { label: 'مراجعة الوقائع قبل الإضافة', compact: 'مراجعة الوقائع' }
   : { label: 'متابعة فتح القضية', compact: 'متابعة' };

 const handleConfirmExisting = async () => {
 if (!selectedExistingCase || !factsToAppend.trim() || isAppending) return;
 setAppendError(null);
 setIsAppending(true);
 const toastId = sileo.show({ type:"loading", title:'جاري تحديث وقائع القضية' });
 try {
 await api.post(`/Case/${selectedExistingCase.id}/facts`, { facts: factsToAppend.trim(), sourceDocuments });
 sileo.success({ title:'تم حفظ الوقائع' });
 dispatch(clearOcrSession());
 releaseUnsaved();
 onClose();
 navigate(caseFilePath(String(selectedExistingCase.id), 'facts'), { state: { documentFactsSaved: true } });
 } catch (error) {
 setAppendError(axiosErrorHandler(error));
 } finally {
 setIsAppending(false);
 sileo.dismiss(toastId);
 }
 };

 return showModal(reviewingAppend ? 'راجع الوقائع قبل الإضافة' : 'أين تريد حفظ الوقائع؟', (
  <div className="office-save-facts" dir="rtl">
    {reviewingAppend && selectedExistingCase ? (
      <section className="office-append-review office-reference-fields">
        <h3 ref={appendReviewHeading} tabIndex={-1}>الوقائع التي ستُضاف إلى «{selectedExistingCase.title}»</h3>
        <p className="office-case-entry-muted">
          {[
            selectedExistingCase.number && `ملف ${selectedExistingCase.number}`,
            selectedExistingCase.court,
            caseDescriptions.get(String(selectedExistingCase.id)),
          ].filter(Boolean).join(' · ')}
        </p>
        <label className="office-field">
          نص الوقائع
          <textarea value={factsToAppend} rows={5} disabled={isAppending} onChange={event => {
            dispatch(setOcrAppendDraft({ caseId, facts: event.currentTarget.value }));
            setAppendError(null);
          }} />
        </label>
        {attachedSources && (
          <section className="office-case-entry-attachments">
            <h4>المستندات التي ستُحفظ في القضية</h4>
            {attachedSources}
          </section>
        )}
      </section>
    ) : (
      <fieldset className="office-save-options">
        <legend className="sr-only">طريقة الحفظ</legend>
        <section className="office-save-option" data-selected={saveDestination === 'existing'}>
          <label>
            <input ref={saveDestination === 'existing' ? selectedDestinationInput : undefined}
              type="radio" name="saveDestination" value="existing" checked={saveDestination === 'existing'}
              disabled={!ocrFacts} onChange={() => setSaveDestination('existing')}/>
            <span className="office-save-radio" aria-hidden="true">{saveDestination === 'existing' ? '◉　' : '○　'}</span>
            إضافة إلى قضية موجودة
          </label>
          {saveDestination === 'existing' && (
            <>
              <OfficeSearch label="ابحث برقم القضية أو اسم الموكل" compactPlaceholder="رقم القضية أو الموكل" value={caseSearch}
                onEnter={() => caseMatchesRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed]')?.focus()}
                onChange={value => {
                  setCaseSearch(value);
                  setCaseLookupPage(1);
                  setCaseLookupPages(1);
                  setLookupStatus('pending');
                  dispatch(setOcrAppendCaseSelection(undefined));
                }}/>
              <div ref={caseMatchesRef} className="office-save-case-matches" role="group" aria-label="القضايا المطابقة">
                {lookupStatus === 'pending' && <OfficePlaceholder variant="list" label="جارٍ البحث عن القضايا…" />}
                {lookupStatus === 'failed' && <button type="button" className="office-link"
                  onClick={() => setLookupAttempt(n => n + 1)}>تعذّر تحميل القضايا. إعادة المحاولة</button>}
                {lookupStatus === 'ready' && !choices.length && (
                  <p>{caseSearch.trim() ? 'لا توجد قضية تطابق بحثك.' : 'لا توجد قضايا محفوظة بعد.'}</p>
                )}
                {lookupStatus === 'ready' && choices.map(item => (
                  <button key={item.id} type="button" aria-pressed={selectedExistingCase?.id === item.id}
                    onClick={() => dispatch(setOcrAppendCaseSelection({
                      caseId: String(item.id), search: caseSearch,
                      ...(caseLookupPage > 1 ? { page: caseLookupPage } : {}),
                    }))}>
                    <b>{[item.number, item.title].filter(Boolean).join(' · ')}</b><small>{[
                      item.court || item.clientName,
                      caseDescriptions.get(String(item.id)),
                    ].filter(Boolean).join(' · ')}</small>
                    {choices.length === 1 && !selectedExistingCase && (
                      <span className="office-save-case-choose" aria-hidden="true">اختيار</span>
                    )}
                  </button>
                ))}
              </div>
              <OfficeRecordPages page={caseLookupPage} pages={caseLookupPages} onChange={page => {
                setLookupStatus('pending');
                setCaseLookupPage(page);
              }} />
            </>
          )}
        </section>
        <section className="office-save-option" data-selected={saveDestination === 'new'}>
          <label>
            <input ref={saveDestination === 'new' ? selectedDestinationInput : undefined}
              type="radio" name="saveDestination" value="new" checked={saveDestination === 'new'}
              onChange={() => setSaveDestination('new')}/>
            <span className="office-save-radio" aria-hidden="true">{saveDestination === 'new' ? '◉　' : '○　'}</span>
            فتح قضية جديدة
          </label>
        </section>
      </fieldset>
    )}
    <div className="office-save-actions office-save-facts-footer">
      {reviewingAppend && appendError && <p role="alert" className="office-case-entry-error office-save-facts-error">{appendError}</p>}
      <OfficeButton icon={ArrowLeft} aria-busy={isAppending}
        disabled={isAppending || (saveDestination === 'existing' &&
          (!selectedExistingCase || lookupStatus !== 'ready' || (reviewingAppend && !factsToAppend.trim())))}
        onClick={() => {
          if (saveDestination === 'new') setStep('defending');
          else if (reviewingAppend) void handleConfirmExisting();
          else {
            setAppendError(null);
            setReviewingAppend(true);
          }
        }}>
        {isAppending ? 'جارٍ حفظ الوقائع…' : reviewingAppend ? 'إضافة الوقائع' : (
          <>
            <span className="office-save-action-full">{destinationAction.label}</span>
            <span className="office-save-action-compact">{destinationAction.compact}</span>
          </>
        )}
      </OfficeButton>
      <OfficeButton secondary disabled={isAppending} onClick={reviewingAppend ? returnToDestination : requestClose}>
        رجوع
      </OfficeButton>
    </div>
  </div>
 ), !reviewingAppend);
 }

 // ─── Step 0: من تدافع عنه ───
 if (step ==='defending') {
 const clientName = sourceClient || 'الموكل';
 const opponentName = sourceOpponent || 'الخصم';
 const defending = watched.defendingParty;
 const isLoading = checkingClients || manualPreparation?.loading;
 return showModal('فتح قضية جديدة', (
 <div className="office-save-facts office-case-entry" dir="rtl">
 <fieldset>
   <legend>من تدافع عنه في هذه القضية؟</legend>
   <div className="office-case-entry-options">
     <label data-selected={defending === 'client'}>
       <input type="radio" value="client" {...register('defendingParty')} disabled={isLoading} />
       {clientName}
     </label>
     <label data-selected={defending === 'opponent'}>
       <input type="radio" value="opponent" {...register('defendingParty')} disabled={isLoading} />
       {opponentName}
     </label>
   </div>
 </fieldset>

 {manualPreparation && (
   <section className="office-manual-preparation office-reference-fields">
     <h3>تجهيز البيانات من نص الوقائع</h3>
     <div className="office-field">
       <label htmlFor={manualFactsId}>نص الوقائع</label>
       <textarea id={manualFactsId} rows={5} value={manualPreparation.text} disabled={isLoading}
         placeholder="اكتب الوقائع أو الصقها هنا"
         onChange={event => {
           const text = event.target.value;
           manualPreparation.onChange(text);
           setValue('caseFacts', text, { shouldDirty: true, shouldValidate: true });
         }} />
     </div>
     {manualPreparation.error}
     <OfficeButton secondary icon={ArrowLeft} className="office-prepare-case" onClick={manualPreparation.onPrepare}
       aria-busy={manualPreparation.loading} aria-disabled={manualPreparation.loading}
       aria-describedby={manualPreparation.error ? 'document-preparation-issue' : undefined}
       disabled={checkingClients || manualPreparation.checking || !manualPreparation.text.trim()}>
       {manualPreparation.loading ? 'جارٍ تجهيز البيانات…' : manualPreparation.checking ? 'جارٍ مراجعة المسودة…' : manualPreparation.label}
     </OfficeButton>
   </section>
 )}

 <div className="office-save-actions">
 <OfficeButton icon={ArrowLeft} disabled={isLoading} aria-busy={checkingClients} onClick={continueFromParty}>
 {checkingClients ? 'جارٍ البحث…' : 'متابعة'}
 </OfficeButton>
 <OfficeButton secondary disabled={isLoading} onClick={generatedCase ? returnToDestination : requestClose}>
 {generatedCase ? 'رجوع' : 'إلغاء'}
 </OfficeButton>
 </div>
 </div>
 ));
 }

 // ─── Step 1: اختيار الموكل من المتشابهين ───
 if (step ==='client-match') {
 const goToForm = (client: TClient | null) => {
 if (client) {
 selectExistingClient(client);
 } else {
 const newClientName = selectedClient ? sourceClientName : watched.clientName;
 setSelectedClient(null);
 setValue('clientName', newClientName, { shouldValidate: true });
 setAutocompleteInputValue('');
 }
 setStep('form');
 };
 return showModal('اختيار الموكل', (
 <div className="office-save-facts office-case-entry" dir="rtl">
 <p className="office-case-entry-muted">موكلون مسجّلون باسم قريب من «{sourceClientName}»</p>
 <div className="office-case-entry-matches">
 {similarClients.length === 0 && (
 <p className="text-sm app-text-muted py-2 text-center">لا توجد نتائج تطابق ما كتبته.</p>
 )}
 {similarClients.map((c) => (
 <button
 key={c.id}
 type="button"
 onClick={() => goToForm(c)}
 data-selected={selectedClient?.id === c.id}
 className="office-secondary"
 >
 <span>{c.clientName}{selectedClient?.id === c.id && <span className="office-case-entry-match-selected">الموكل المختار</span>}</span>
 {c.phoneNumber && <small>{c.phoneNumber}</small>}
 </button>
 ))}
 </div>

 <div className="office-save-actions">
 <OfficeButton secondary onClick={() => goToForm(null)}>إضافة كموكل جديد</OfficeButton>
 <OfficeButton secondary onClick={() => setStep('defending')}>رجوع</OfficeButton>
 </div>
 </div>
 ));
 }

 const reviewSections = step === 'review' ? [
   { title: 'بيانات القضية', fields: [
     { label: 'عنوان القضية', value: watched.caseTitle, fullWidth: true },
     { label: 'رقم الدعوى', value: watched.caseNumber },
     { label: 'نوع القضية', value: selectedCaseTypeLabels.join(' / ') },
     { label: 'المحكمة', value: watched.court },
   ] },
   { title: 'الأطراف', fields: [
     { label: clientLabel, value: watched.clientName },
     { label: 'نوع الموكل', value: selectedClient ? 'موكل موجود' : 'موكل جديد' },
     { label: opponentLabel, value: watched.opponentName },
     { label: 'رقم الهاتف', value: selectedClient ? selectedClient.phoneNumber : watched.newClientPhone },
     ...(!selectedClient ? [
       { label: 'البريد الإلكتروني', value: watched.newClientEmail },
       { label: 'الرقم القومي', value: watched.newClientNationalId },
       { label: 'المحافظة', value: watched.newClientGovernorate },
       { label: 'العنوان', value: watched.newClientAddress },
       { label: 'ملاحظات الموكل', value: watched.newClientNotes, fullWidth: true },
     ].filter(item => item.value) : []),
   ] },
   { title: 'تفاصيل القضية', fields: [
     { label: 'وصف القضية', value: watched.caseDescription, fullWidth: true },
     { label: 'وقائع القضية (مفصلة)', value: watched.caseFacts, fullWidth: true },
     { label: 'الطلبات القانونية', value: watched.legalRequests, fullWidth: true },
     { label: 'اللوائح الداخلية', value: (watched.internalRegulationIds ?? [])
       .map(id => internalRegulations.find(regulation => regulation.id === id)?.title)
       .filter(Boolean).join('، ') || 'لا توجد لوائح مرتبطة', fullWidth: true },
   ] },
 ] : [];

 return showModal(step === 'review' ? 'مراجعة بيانات القضية' : 'فتح قضية جديدة', (
 <form
 onSubmit={handleSubmit(onSubmit)}
 className="office-save-facts office-case-entry office-reference-fields"
 dir="rtl"
 >
 {step !=='review' ? (
 <>
 {/* ─── Section 1: بيانات القضية ─── */}
 <section className="office-case-entry-section">
 <h2>بيانات القضية</h2>
 <div className="grid grid-cols-1 gap-3">
 <CustomInput
  labelPlacement="outside-top"
 type="text"
 variant="bordered"
 label="عنوان القضية"
 isInvalid={!!errors.caseTitle}
 errorMessage={errors.caseTitle?.message}
 {...register('caseTitle')}
 />
  <div className="flex flex-col gap-1">
  <CustomInput
   labelPlacement="outside-top"
  type="text"
  variant="bordered"
  label="رقم الدعوى"
  classNames={{ input: "office-case-entry-number" }}
  isDisabled={noCaseNumber}
  isInvalid={!!errors.caseNumber}
  errorMessage={errors.caseNumber?.message}
  {...(() => {
  const { onChange, ...rest } = register('caseNumber');
  return {
  ...rest,
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
  if (e.target.value) {
  e.target.value = normalizeDigits(String(e.target.value));
  }
  onChange(e);
  }
  };
  })()}
  />
  <button
  type="button"
  aria-label={noCaseNumber ? 'إلغاء — القضية لديها رقم دعوى' : 'القضية ليس لها رقم دعوى بعد'}
  onClick={() => {
  if (noCaseNumber) {
  setNoCaseNumber(false);
  setValue('caseNumber','');
  } else {
  setNoCaseNumber(true);
  setValue('caseNumber','بدون رقم', { shouldValidate: true });
  }
  }}
  className="office-link office-case-entry-missing"
  >
  {noCaseNumber ? 'إدخال رقم الدعوى' : 'لا يوجد رقم دعوى بعد؟'}
  </button>
  </div>
 </div>
 <div className="grid grid-cols-1 gap-3">
 <Controller
 name="caseTypes"
 control={control}
 render={({ field }) => (
 <OfficeMultiSelect
 labelPlacement="outside-top"
 label="نوع القضية"
 variant="bordered"
 classNames={selectClass}
 popoverProps={{ portalContainer: dialogElement }}
 isInvalid={!!errors.caseTypes}
 errorMessage={errors.caseTypes?.message as string}
 selectedKeys={new Set(field.value ?? [])}
 onSelectionChange={(keys) => {
 field.onChange(Array.from(keys).map(String));
 }}
 >
 {caseType.map((ct) => (
 <SelectItem key={String(ct.id)}>
 {ct.title}
 </SelectItem>
 ))}
 </OfficeMultiSelect>
 )}
 />
 <Controller
 name="internalRegulationIds"
 control={control}
 render={({ field }) => (
 <OfficeMultiSelect
 labelPlacement="outside-top"
 label="اللوائح الداخلية"
 popoverProps={{ portalContainer: dialogElement }}
 variant="bordered"
 placeholder="اختياري — اختر اللوائح المرتبطة بالقضية"
 classNames={selectClass}
 selectedKeys={new Set(field.value ?? [])}
 onSelectionChange={(keys) => {
 field.onChange(
 keys ==='all'
 ? internalRegulations.filter((regulation) => regulation.isActive).map((regulation) => regulation.id)
 : Array.from(keys).map(String)
 );
 }}
 >
 {internalRegulations
 .filter((regulation) => regulation.isActive)
 .map((regulation) => (
 <SelectItem key={regulation.id}>
 {regulation.title}
 </SelectItem>
 ))}
 </OfficeMultiSelect>
 )}
 />
 <p className="text-xs app-text-muted">
 سيتم استخدام اللوائح المختارة مع نوع القضية في التحليل القانوني.
 </p>
  <div className="flex flex-col gap-1">
  <CustomInput
   labelPlacement="outside-top"
  type="text"
  variant="bordered"
  label="المحكمة"
   isDisabled={noCourt}
  isInvalid={!!errors.court}
  errorMessage={errors.court?.message}
  {...register('court')}
  />
  <button
  type="button"
  aria-label={noCourt ? 'إلغاء — القضية لديها محكمة' : 'القضية ليس لها محكمة بعد'}
  onClick={() => {
  if (noCourt) {
  setNoCourt(false);
  setValue('court','');
  } else {
  setNoCourt(true);
  setValue('court','بدون محكمة', { shouldValidate: true });
  }
  }}
  className="office-link office-case-entry-missing"
  >
  {noCourt ? 'إدخال اسم المحكمة' : 'لا توجد محكمة بعد؟'}
  </button>
  </div>
 </div>
 </section>

 {/* ─── Section 2: الأطراف ─── */}
 <section className="office-case-entry-section">
 <h2>الأطراف</h2>
 <Autocomplete
 label="ابحث عن موكل موجود"
 labelPlacement="outside"
 variant="bordered"
 classNames={autocompleteClass}
 popoverProps={{ portalContainer: dialogElement }}
 placeholder="اكتب اسم الموكل أو رقم هاتفه"
 inputValue={autocompleteInputValue}
 selectedKey={selectedClient?.id ?? null}
 onInputChange={(val) => {
 setAutocompleteInputValue(val);
 if (!val && selectedClient) handleNewClientMode();
 }}
 onSelectionChange={(key) => handleClientSelect(key as string)}
 items={clientOptions}
 >
 {(client) => (
 <AutocompleteItem
 key={client.id}
 textValue={client.clientName}
 className="text-[var(--title-color)] data-[hover=true]:bg-[var(--accent-soft)] data-[selected=true]:text-[var(--main-color)]"
 >
 <span className="office-case-client-option">
   <span>{client.clientName}</span>
   <small>{client.phoneNumber?.trim() ? <bdi dir="ltr">{client.phoneNumber.trim()}</bdi> : 'بدون رقم هاتف'}</small>
 </span>
 </AutocompleteItem>
 )}
 </Autocomplete>

 {selectedClient && (
 <div className="office-case-client-confirmation">
 <span className="font-semibold">تم اختيار {selectedClient.clientName}
   {selectedClient.phoneNumber?.trim() && <> · <bdi dir="ltr">{selectedClient.phoneNumber.trim()}</bdi></>}
 </span>
 <button type="button" aria-label="إلغاء الاختيار وإضافة موكل جديد" className="app-text-muted underline text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--main-color)] rounded" onClick={handleNewClientMode}>
 إضافة موكل جديد بدلاً من ذلك
 </button>
 </div>
 )}

 <div className="grid grid-cols-1 gap-3">
 <CustomInput
  labelPlacement="outside-top"
 type="text"
 variant="bordered"
 label={clientLabel}
 isInvalid={!!errors.clientName}
 errorMessage={errors.clientName?.message}
 isReadOnly={Boolean(selectedClient)}
 value={watched.clientName}
 {...register('clientName')}
 />
 <CustomInput
  labelPlacement="outside-top"
 type="text"
 variant="bordered"
 label={`${opponentLabel} (اختياري)`}
 isInvalid={!!errors.opponentName}
 errorMessage={errors.opponentName?.message}
 {...register('opponentName')}
 />
 </div>

 {!selectedClient && (
 <div className="office-case-entry-client">
 <h3>بيانات الموكل الجديد</h3>

 <CustomInput
  labelPlacement="outside-top"
 type="tel"
 variant="bordered"
 label="رقم الهاتف"
 dir="ltr"
 isInvalid={!!errors.newClientPhone}
 errorMessage={errors.newClientPhone?.message}
 {...register('newClientPhone')}
 />

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <CustomInput
  labelPlacement="outside-top"
 type="email"
 variant="bordered"
 label="البريد الإلكتروني"
 isInvalid={!!errors.newClientEmail}
 errorMessage={errors.newClientEmail?.message}
 {...register('newClientEmail')}
 />
 <CustomInput
  labelPlacement="outside-top"
 type="text"
 variant="bordered"
 label="الرقم القومي"
 isInvalid={!!errors.newClientNationalId}
 errorMessage={errors.newClientNationalId?.message}
 {...register('newClientNationalId')}
 />
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <CustomInput
  labelPlacement="outside-top"
 type="text"
 variant="bordered"
 label="المحافظة"
 isInvalid={!!errors.newClientGovernorate}
 errorMessage={errors.newClientGovernorate?.message}
 {...register('newClientGovernorate')}
 />
 <CustomInput
  labelPlacement="outside-top"
 type="text"
 variant="bordered"
 label="العنوان"
 isInvalid={!!errors.newClientAddress}
 errorMessage={errors.newClientAddress?.message}
 {...register('newClientAddress')}
 />
 </div>

 <Textarea
 variant="bordered"
 labelPlacement="outside"
 label="ملاحظات"
 isInvalid={!!errors.newClientNotes}
 errorMessage={errors.newClientNotes?.message}
 {...register('newClientNotes')}
 />
 </div>
 )}
 </section>

 {/* ─── Section 3: تفاصيل القضية ─── */}
 <section className="office-case-entry-section">
 <h2>تفاصيل القضية</h2>
 <Textarea
 variant="bordered"
 labelPlacement="outside"
 label="وصف القضية"
 isInvalid={!!errors.caseDescription}
 errorMessage={errors.caseDescription?.message}
 {...register('caseDescription')}
 />
 <div className="grid grid-cols-1 gap-3">
 <Textarea
 variant="bordered"
 labelPlacement="outside"
 label="وقائع القضية (مفصلة)"
 placeholder="يرجى كتابة الأحداث والوقائع بتفصيل دقيق..."
 isInvalid={!!errors.caseFacts}
 errorMessage={errors.caseFacts?.message}
 {...register('caseFacts')}
 />
 <Textarea
 variant="bordered"
 labelPlacement="outside"
 label="الطلبات القانونية"
 isInvalid={!!errors.legalRequests}
 errorMessage={errors.legalRequests?.message}
 {...register('legalRequests')}
 />
 </div>
 </section>
 </>
 ) : (
 <>
 {reviewSections.map(({ title, fields }) => (
   <section className="office-case-entry-section" key={title}>
     <h2>{title}</h2>
     <dl className="office-case-entry-summary">
       {fields.map((field) => (
         <div key={field.label} className={'fullWidth' in field && field.fullWidth ? 'office-case-entry-summary-wide' : undefined}>
           <dt>{field.label}</dt>
           <dd>{field.value || 'غير محدد'}</dd>
         </div>
       ))}
     </dl>
   </section>
 ))}
 {attachedSources && (
   <section className="office-case-entry-section office-case-entry-attachments">
     <h2>المستندات التي ستُحفظ في القضية</h2>
     {attachedSources}
   </section>
 )}
 </>
 )}

 {submitError && (
 <div
 role="alert"
 aria-live="assertive"
 className="rounded-xl border border-danger-300 bg-danger-50 px-4 py-3 text-sm font-medium text-danger-700 dark:border-danger-700 dark:bg-danger-950/40 dark:text-danger-300"
 >
 <p className="font-semibold">لم تكتمل العملية</p>
 <p className="mt-1">{submitError}</p>
 </div>
 )}

 <div className="office-save-actions office-case-entry-footer">
   <OfficeButton type="submit" icon={ArrowLeft} disabled={isSubmitting} aria-busy={isSubmitting}>
     {isSubmitting ? 'جارٍ الحفظ…' : step === 'review' ? 'تأكيد وإنشاء القضية' : 'مراجعة البيانات'}
   </OfficeButton>
   <OfficeButton secondary disabled={isSubmitting}
     onClick={() => setStep(step === 'review' ? 'form' : similarClients.length ? 'client-match' : 'defending')}>
     {step === 'review' ? 'رجوع للتعديل' : 'رجوع'}
   </OfficeButton>
 </div>
 </form>
 ));
};

export default AddNewCaseFromOCRForm;
