import { createSlice, isAnyOf, type PayloadAction } from"@reduxjs/toolkit";
import type { TLoading } from"../../types/types";
import thunkOcrExtract from"./thunk/thunkOcrExtract";
import { isString } from"@mohamy/shared-utils";
import thunkGenerateCase from"./thunk/thunkGenerateCase";

import thunkAuthMe from '../auth/thunk/thunkAuthMe';
import thunkAuthLogin from '../auth/thunk/thunkAuthLogin';
import thunkLogout from '../auth/thunk/thunkLogout';

type TCaseData = {
 title: string;
 number: string;
 CaseTypeIds: number[]; // legacy field (may be empty)
 caseTypeIds: number[]; // matched IDs returned by AI from the available types list
 types: string[]; // raw type names from AI (e.g. ["جنحة","مدني"])
 court: string;
 clientName: string;
 opponentName: string;
 apponentName: string;
 description: string;
 facts: string;
 legalClaims: string;
 IsExistedClient: boolean;
 clientId: string;
} | null;

export type TOcrPersistedResult = {
 fileName: string;
 text: string;
 fileType:'image' |'pdf' |'pdf-page' |'word';
 pageNumber?: number;
 totalPages?: number;
 imageUrl?: string;
};

export type OcrReviewPosition = { pageIndex: number; side: 'text' | 'image' };

const initialReviewPosition: OcrReviewPosition = { pageIndex: 0, side: 'text' };

function normalizeReviewPosition(position: Partial<OcrReviewPosition> | null | undefined, pages: TOcrPersistedResult[]): OcrReviewPosition {
 const requestedIndex = position?.pageIndex;
 const pageIndex = typeof requestedIndex === 'number' && Number.isSafeInteger(requestedIndex) && requestedIndex >= 0
   ? Math.min(requestedIndex, Math.max(0, pages.length - 1)) : 0;
 const side = position?.side === 'image' && requestedIndex === pageIndex && pages[pageIndex]?.imageUrl
   ? 'image' : 'text';
 return { pageIndex, side };
}

export type OcrAppendCaseSelection = { caseId: string; search: string; page?: number };

type TInitialState = {
 ownerId?: string;
 extractRequest?: string;
 generateRequest?: string;
 image: string[],
 extractedText: string | null;
 generatedCase: TCaseData | null,
 generatedCaseFingerprint?: string;
 appendDrafts: Record<string, string>;
 appendCaseSelection?: OcrAppendCaseSelection;
 ocrResults: TOcrPersistedResult[],
 reviewPosition: OcrReviewPosition;
 manualText: string,
 loading: TLoading,
 error: string | null,
}

export const OCR_STORAGE_KEY ='mohamy_ocr_session';

export const ocrStorageKey = (owner: string) => OCR_STORAGE_KEY + ':' + owner;

const loadPersistedOcr = (owner: string): Partial<TInitialState> | null => {
 try {
 const raw = localStorage.getItem(ocrStorageKey(owner));
 if (!raw) return null;
 const data = JSON.parse(raw);
 const selection = data.appendCaseSelection;
 const selectionPage = Number.isSafeInteger(selection?.page) && selection.page > 1 ? selection.page : undefined;
 const ocrResults = (data.ocrResults ?? []).map((page: TOcrPersistedResult) =>
 page.text === '— حدث خطأ أثناء استخراج النص —' ? { ...page, text: '' } : page);
 return {
 ocrResults,
 reviewPosition: normalizeReviewPosition(data.reviewPosition, ocrResults),
 generatedCase: data.generatedCase ?? null,
 generatedCaseFingerprint: data.generatedCase && typeof data.generatedCaseFingerprint === 'string'
   && /^[a-f0-9]{64}$/.test(data.generatedCaseFingerprint) ? data.generatedCaseFingerprint : undefined,
 appendDrafts: data.generatedCase && data.appendDrafts && typeof data.appendDrafts === 'object'
   ? Object.fromEntries(Object.entries(data.appendDrafts).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
   : {},
 appendCaseSelection: data.generatedCase && typeof selection?.caseId === 'string' && selection.caseId
   && typeof selection.search === 'string' ? {
     caseId: selection.caseId,
     search: selection.search,
     ...(selectionPage ? { page: selectionPage } : {}),
   } : undefined,
 extractedText: data.extractedText ?? null,
 manualText: data.manualText ??'',
 };
 } catch {
 return null;
 }
};



const initialState: TInitialState = {
 image: [],
 extractedText: null,
 generatedCase: null,
 appendDrafts: {},
 ocrResults: [],
 reviewPosition: initialReviewPosition,
 manualText: '',
 loading:'idle',
 error: null,
}


const ocrSlice = createSlice({
 name:'ocr',
 initialState,
 reducers: {
 setImage: (state, action) => {
 state.image = action.payload;
 },
 setOcrResults: (state, action: PayloadAction<TOcrPersistedResult[]>) => {
 state.ocrResults = action.payload;
 state.reviewPosition = normalizeReviewPosition(state.reviewPosition, action.payload);
 },
 excludeBlankOcrPage: state => {
   const { pageIndex } = state.reviewPosition;
   const page = state.ocrResults[pageIndex];
   if (!page || page.text.trim()) return;
   state.ocrResults.splice(pageIndex, 1);
   state.reviewPosition = normalizeReviewPosition({ pageIndex, side: 'text' }, state.ocrResults);
 },
 appendOcrResults: (state, action: PayloadAction<{
   ownerId?: string;
   pages: TOcrPersistedResult[];
   keepReviewPosition: boolean;
 }>) => {
   const { ownerId, pages, keepReviewPosition } = action.payload;
   if (ownerId !== state.ownerId || !pages.length) return;
   const firstNewPage = state.ocrResults.length;
   state.ocrResults.push(...pages);
   if (!keepReviewPosition || firstNewPage === 0) state.reviewPosition = { pageIndex: firstNewPage, side: 'text' };
 },
 setOcrPageText: (state, action: PayloadAction<{ pageIndex: number; text: string }>) => {
   const { pageIndex, text } = action.payload;
   const page = state.ocrResults[pageIndex];
   if (page) page.text = text;
 },
 setOcrReviewPosition: (state, action: PayloadAction<OcrReviewPosition>) => {
 state.reviewPosition = normalizeReviewPosition(action.payload, state.ocrResults);
 },
 setManualText: (state, action) => {
 state.manualText = action.payload;
 },
 setOcrAppendDraft: (state, action: PayloadAction<{ caseId: string; facts: string }>) => {
   if (!state.generatedCase) return;
   const { caseId, facts } = action.payload;
   state.appendDrafts = { ...state.appendDrafts, [caseId]: facts };
 },
 setOcrAppendCaseSelection: (state, action: PayloadAction<OcrAppendCaseSelection | undefined>) => {
   if (state.generatedCase) state.appendCaseSelection = action.payload;
 },
 clearOcrSession: (state) => {
 state.ocrResults = [];
 state.reviewPosition = initialReviewPosition;
 state.generatedCase = null;
 state.generatedCaseFingerprint = undefined;
 state.appendDrafts = {};
 state.appendCaseSelection = undefined;
 state.extractedText = null;
 state.manualText ='';
 state.image = [];
 state.extractRequest = undefined;
 state.generateRequest = undefined;
 },
 },
 extraReducers(builder) {
 builder
 // thunkOcrExtract
 .addCase(thunkOcrExtract.pending, (state, action) => {
 state.extractRequest = action.meta.requestId;
 state.loading ='pending';
 state.error = null;
 })
 .addCase(thunkOcrExtract.fulfilled, (state, action) => {
 if (state.extractRequest !== action.meta.requestId) return;
 state.loading ='succeeded';
 state.extractedText = Array.isArray(action.payload) ? action.payload.join('\n') : (action.payload as unknown as string);
 })
 .addCase(thunkOcrExtract.rejected, (state, action) => {
 if (state.extractRequest !== action.meta.requestId) return;
 state.loading ='failed';
 if (isString(action.payload)) {
 state.error = action.payload;
 }
 })
 // thunkGenerateCase
 .addCase(thunkGenerateCase.pending, (state, action) => {
 state.generateRequest = action.meta.requestId;
 state.loading ='pending';
 state.error = null;
 })
 .addCase(thunkGenerateCase.fulfilled, (state, action) => {
 if (state.generateRequest !== action.meta.requestId) return;
 state.loading ='succeeded';
 state.generatedCase = action.payload;
 state.appendDrafts = {};
 state.appendCaseSelection = undefined;
 state.generatedCaseFingerprint = action.payload && typeof action.meta.arg !== 'string'
   ? action.meta.arg.inputFingerprint : undefined;
 })
 .addCase(thunkGenerateCase.rejected, (state, action) => {
 if (state.generateRequest !== action.meta.requestId) return;
 state.loading ='failed';
 if (isString(action.payload)) {
 state.error = action.payload;
 }
 })
 .addMatcher(isAnyOf(thunkAuthMe.fulfilled, thunkAuthLogin.fulfilled), (state, action) => {
   const ownerId = action.payload.userId;
   if (state.ownerId === ownerId) return;
   return { ...initialState, ...loadPersistedOcr(ownerId), ownerId };
 })
 .addMatcher(action => action.type === 'auth/logOut' || action.type === thunkLogout.pending.type ||
   (thunkAuthMe.rejected.match(action) && Boolean(action.payload?.signedOut)), () => initialState);
 },
});

export const { setImage, setOcrResults, excludeBlankOcrPage, appendOcrResults, setOcrPageText, setOcrReviewPosition, setManualText,
 setOcrAppendDraft, setOcrAppendCaseSelection, clearOcrSession } = ocrSlice.actions;

export default ocrSlice.reducer;
