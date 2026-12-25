import thunkAuthLogin from './auth/thunk/thunkAuthLogin';
import thunkAuthMe from './auth/thunk/thunkAuthMe';
import thunkLogout, { logoutKey } from './auth/thunk/thunkLogout';
import { combineReducers, configureStore, isAction, isPending, isFulfilled, isRejected, type Middleware, type UnknownAction } from'@reduxjs/toolkit';
import authSlice, { logOut } from './auth/authSlice';
import { registerLogoutDispatcher } from '../APIs/api';
import { claimCaseContent, clearCaseContent } from '../utils/caseContentStorage';
import { allowUnload } from '../utils/unsavedWork';
import { forgetAllSelections } from '../hooks/selectionQueue';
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

const officeReducer = combineReducers({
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
});

type OfficeState = ReturnType<typeof officeReducer>;

function endsSession(action: UnknownAction) {
  return logOut.match(action) || thunkLogout.pending.match(action) ||
    (thunkAuthMe.rejected.match(action) && Boolean(action.payload?.signedOut));
}

function changesOwner(state: OfficeState | undefined, action: UnknownAction) {
  return (thunkAuthLogin.fulfilled.match(action) || thunkAuthMe.fulfilled.match(action))
    && state?.auth.user?.userId !== action.payload.userId;
}

// Only settle requests that started in this session, even if a previous account's response arrives late.
const sessionRequests: Middleware<object, OfficeState> = ({ getState }) => {
  const pending = new Set<string>();
  return next => action => {
    if (!isAction(action)) return next(action);
    if ((isFulfilled(action) || isRejected(action)) && !pending.delete(action.meta.requestId)) return action;
    if (endsSession(action) || changesOwner(getState(), action)) pending.clear();
    if (isPending(action)) pending.add(action.meta.requestId);
    return next(action);
  };
};

function forgetCaseContent() {
  clearCaseContent();
  forgetAllSelections();
}

// Explicit sign-out removes client data from this browser. An expired session keeps it for the
// same lawyer, and any other account that signs in starts without it.
const caseContentLifecycle: Middleware = () => next => action => {
  const signingOut = thunkLogout.pending.match(action);
  if (signingOut) {
    // Other tabs read this flag to tell a sign-out from an expired session.
    try { localStorage.setItem(logoutKey, '1'); } catch { /* storage unavailable */ }
  }
  if (thunkAuthLogin.fulfilled.match(action) || thunkAuthMe.fulfilled.match(action)) {
    claimCaseContent(action.payload.userId);
  }
  const result = next(action);
  // Repeated after the request, once every screen has closed and stopped writing.
  if (signingOut || thunkLogout.fulfilled.match(action) || thunkLogout.rejected.match(action)) forgetCaseContent();
  return result;
};

export const store = configureStore({
  reducer: (state: OfficeState | undefined, action: UnknownAction): OfficeState =>
    officeReducer(endsSession(action) || changesOwner(state, action) ? undefined : state, action),
  middleware: defaults => defaults().concat(sessionRequests, caseContentLifecycle),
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
// Set once another tab changed the session, so the reload cannot write this tab's draft back.
let sessionReplaced = false;
function flushPendingOcrSession() {
 if (saveTimer === undefined || sessionReplaced) return;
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
   if (sessionReplaced) return;
   if (event.key === logoutKey && event.oldValue !== event.newValue) {
     sessionReplaced = true;
     forgetCaseContent();
     allowUnload();
     window.location.reload();
     return;
   }
   if (event.key !== 'user' || event.newValue === event.oldValue) return;
   let nextOwner: string | undefined;
   try { nextOwner = event.newValue ? JSON.parse(event.newValue).userId : undefined; } catch { /* invalid session */ }
   const currentOwner = store.getState().ocr.ownerId;
   if (currentOwner && nextOwner !== currentOwner) {
     // An expired session keeps the draft for the same lawyer. A new account must not see it.
     if (nextOwner) claimCaseContent(nextOwner);
     else flushPendingOcrSession();
     sessionReplaced = true;
     allowUnload();
     window.location.reload();
   }
 });
}

store.subscribe(() => {
 const current = store.getState().ocr;
 if (current === prevOcrRef) return;
 // Keep the last edits when the session expires. An explicit sign-out clears them right after.
 if (saveTimer !== undefined && prevOcrRef.ownerId && !current.ownerId) {
   saveOcrToStorage(prevOcrRef as unknown as TOcrSlice, ocrStorageKey(prevOcrRef.ownerId));
 }
 prevOcrRef = current;
 if (saveTimer) clearTimeout(saveTimer);
 saveTimer = current.ownerId ? setTimeout(flushPendingOcrSession, 300) : undefined;
});

// Infer the `RootState` and `AppDispatch` types from the store itself
export type RootState = ReturnType<typeof store.getState>;
// Inferred type for the store dispatch
export type AppDispatch = typeof store.dispatch;
