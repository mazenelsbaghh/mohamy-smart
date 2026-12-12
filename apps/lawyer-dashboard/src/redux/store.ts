import { configureStore } from'@reduxjs/toolkit';
import authSlice, { logOut } from './auth/authSlice';
import { registerLogoutDispatcher } from '../APIs/api';
import ocrSlice, { OCR_STORAGE_KEY, ocrStorageKey, type OcrAppendCaseSelection, type OcrReviewPosition } from'./ocr/ocrSlice';
import clientsSlice from'./clients/clientsSlice';
import casesSlice from'./cases/casesSlice';
import smartAnalysisReducer from'./analysis/smartAnalysisSlice';
import preparingStatementOfClaimsSlice from'./analysis/preparingStatementOfClaims/preparingStatementOfClaimsUnifiedSlice';
import reportSlice from'./reports/reportSlice';
import caseTypeSlice from'./caseType/caseTypeSlice';
import subscriptionSlice from'./subscription/subscriptionSlice';
import taskSlice from'./task/taskSlice';
import settingsSlice from'./settings/settingsSlice';
import aiJobsReducer from'./aiJobs/aiJobsSlice';
import agendaSlice from'./agenda/agendaSlice';
import documentHandoffReducer from'./documentHandoff/documentHandoffSlice';
import clientTransactionReducer from'./clientTransactions/clientTransactionSlice';
import appealBriefReducer from'./appealBrief/appealBriefSlice';
import adminComplaintReducer from'./adminComplaint/adminComplaintSlice';

import rulingAnalysisReducer from'./rulingAnalysis/rulingAnalysisWorkflowSlice';
import legalWarningReducer from'./legalWarning/legalWarningSlice';
import execRequestReducer from'./execRequest/execRequestSlice';
import processServerPapersReducer from'./processServerPapers/processServerPapersSlice';
import legalContractsReducer from'./legalContracts/legalContractsSlice';
import internalRegulationsReducer from'./internalRegulations/internalRegulationsSlice';

export const store = configureStore({
 reducer: {
 auth: authSlice,
 ocr: ocrSlice,
 clients: clientsSlice,
 cases: casesSlice,
 caseType: caseTypeSlice,
 reports: reportSlice,
 tasks: taskSlice,
 smartAnalysis: smartAnalysisReducer,
 preparingStatementOfClaimsSlice: preparingStatementOfClaimsSlice,
 subscription: subscriptionSlice,
 settings: settingsSlice,
 aiJobs: aiJobsReducer,
 agenda: agendaSlice,
 documentHandoffs: documentHandoffReducer,
 clientTransactions: clientTransactionReducer,
 appealBrief: appealBriefReducer,
 adminComplaint: adminComplaintReducer,

 legalWarning: legalWarningReducer,
 execRequest: execRequestReducer,
 rulingAnalysis: rulingAnalysisReducer,
 processServerPapers: processServerPapersReducer,
 legalContracts: legalContractsReducer,
 internalRegulations: internalRegulationsReducer,
 },
});

registerLogoutDispatcher(() => {
 if (store.getState().auth.status === 'authenticated') store.dispatch(logOut());
});

type TOcrSlice = {
 ocrResults?: Array<Record<string, unknown> & { imageUrl?: string }>;
 generatedCase?: unknown;
 generatedCaseFingerprint?: string;
 appendDrafts?: Record<string, string>;
 appendCaseSelection?: OcrAppendCaseSelection;
 reviewPosition?: OcrReviewPosition;
 extractedText?: unknown;
 manualText?: unknown;
};

const MAX_PERSISTED_OCR_IMAGE_CHARS = 3_500_000;

function sanitizeOcrResultsForStorage(ocrResults: TOcrSlice['ocrResults']) {
 let imageChars = 0;

 return ocrResults?.map((result) => {
 const imageUrl = typeof result.imageUrl ==='string' ? result.imageUrl :'';
 if (!imageUrl) return result;

 imageChars += imageUrl.length;
 if (imageChars > MAX_PERSISTED_OCR_IMAGE_CHARS) {
 return { ...result, imageUrl:'' };
 }

 return result;
 }) ?? [];
}

function saveOcrToStorage(ocr: TOcrSlice, key: string) {
 const { ocrResults, generatedCase, generatedCaseFingerprint, appendDrafts, appendCaseSelection, reviewPosition, extractedText, manualText } = ocr;
 const draft = { generatedCase, generatedCaseFingerprint, appendDrafts, appendCaseSelection, reviewPosition, extractedText, manualText };
 try {
 if (!ocrResults?.length && !generatedCase && !extractedText && !manualText) {
 localStorage.removeItem(key);
 return;
 }
 localStorage.setItem(key, JSON.stringify({
 ...draft,
 ocrResults: sanitizeOcrResultsForStorage(ocrResults),
 }));
 } catch {
 try {
 const fallback = {
 ...draft,
 ocrResults: sanitizeOcrResultsForStorage(ocrResults).map(result => ({ ...result, imageUrl: '' })),
 };
 localStorage.setItem(key, JSON.stringify(fallback));
 } catch { /* swallow */ }
 }
}

let prevOcrRef = store.getState().ocr;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function flushPendingOcrSession() {
 if (saveTimer === undefined) return;
 clearTimeout(saveTimer);
 saveTimer = undefined;
 const { ocr, auth } = store.getState();
 if (ocr.ownerId && auth.user?.userId === ocr.ownerId && auth.status === 'authenticated') {
   saveOcrToStorage(ocr as unknown as TOcrSlice, ocrStorageKey(ocr.ownerId));
 }
}

if (typeof window !== 'undefined') {
 // Unscoped drafts from older versions have no verifiable owner.
 try { localStorage.removeItem(OCR_STORAGE_KEY); } catch { /* storage unavailable */ }
 window.addEventListener('pagehide', flushPendingOcrSession);
 window.addEventListener('storage', event => {
   if (event.key !== 'user' || event.newValue === event.oldValue) return;
   let nextOwner: string | undefined;
   try { nextOwner = event.newValue ? JSON.parse(event.newValue).userId : undefined; } catch { /* invalid session */ }
   const currentOwner = store.getState().ocr.ownerId;
   if (currentOwner && nextOwner !== currentOwner) {
     clearTimeout(saveTimer);
     saveTimer = undefined;
     try { localStorage.removeItem(ocrStorageKey(currentOwner)); } catch { /* storage unavailable */ }
     window.location.reload();
   }
 });
}

store.subscribe(() => {
 const current = store.getState().ocr;
 if (current === prevOcrRef) return;
 if (prevOcrRef.ownerId && current.ownerId !== prevOcrRef.ownerId) {
   try { localStorage.removeItem(ocrStorageKey(prevOcrRef.ownerId)); } catch { /* unavailable */ }
 }
 prevOcrRef = current;
 if (saveTimer) clearTimeout(saveTimer);
 saveTimer = setTimeout(flushPendingOcrSession, 300);
});

// Infer the `RootState` and `AppDispatch` types from the store itself
export type RootState = ReturnType<typeof store.getState>;
// Inferred type for the store dispatch
export type AppDispatch = typeof store.dispatch;
