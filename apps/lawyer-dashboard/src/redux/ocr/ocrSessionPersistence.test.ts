import { expect, it } from 'vitest';
import { store } from '../store';
import ocrReducer, { appendOcrResults, clearOcrSession, ocrStorageKey, setManualText, setOcrAppendCaseSelection,
  setOcrAppendDraft, setOcrPageText, setOcrResults, setOcrReviewPosition } from './ocrSlice';
import thunkGenerateCase from './thunk/thunkGenerateCase';

it('keeps edited text and the active review page on immediate reload and honors a subsequent clear', () => {
  const session = { type: 'auth/me/fulfilled', payload: { userId: 'lawyer-a' } };
  store.dispatch(session);
  const key = ocrStorageKey('lawyer-a');
  const firstPage = { fileName: 'صحيفة.docx', fileType: 'word' as const, text: 'الصفحة الأولى' };
  const corrected = { fileName: 'خطاب.jpg', fileType: 'image' as const, text: 'التاريخ بعد التصحيح', imageUrl: 'data:image/jpeg;base64,eA==' };
  store.dispatch(setOcrResults([firstPage, corrected]));
  store.dispatch(setOcrReviewPosition({ pageIndex: 1, side: 'image' }));
  window.dispatchEvent(new Event('pagehide'));
  const restored = ocrReducer(undefined, session);
  expect(restored.ocrResults).toEqual([firstPage, corrected]);
  expect(restored.reviewPosition).toEqual({ pageIndex: 1, side: 'image' });
  expect(ocrReducer(restored, setOcrResults([firstPage])).reviewPosition).toEqual({ pageIndex: 0, side: 'text' });

  store.dispatch({ type: 'auth/logout/pending' });
  expect(store.getState().ocr.ocrResults).toEqual([]);
  store.dispatch({ type: 'auth/me/fulfilled', payload: { userId: 'lawyer-b' } });
  expect(store.getState().ocr.ocrResults).toEqual([]);
  store.dispatch(clearOcrSession());
  window.dispatchEvent(new Event('pagehide'));
  expect(localStorage.getItem(key)).toBeNull();
});

it('restores a prepared case and keeps reviewed facts specific to each destination until the preparation changes', () => {
  const session = { type: 'auth/me/fulfilled', payload: { userId: 'lawyer-prepared' } };
  store.dispatch(session);
  store.dispatch(clearOcrSession());
  const revisedText = 'استلم الموكل الخطاب وأرفق صورة منه.';
  const inputFingerprint = 'a'.repeat(64);
  const request = { revisedText, inputFingerprint };
  const generatedCase = { title: 'قضية استلام خطاب', facts: revisedText };
  store.dispatch(setManualText(revisedText));
  store.dispatch(thunkGenerateCase.pending('prepare-1', request));
  store.dispatch(thunkGenerateCase.fulfilled(generatedCase, 'prepare-1', request));
  store.dispatch(setOcrAppendDraft({ caseId: '104', facts: 'استلام الخطاب ثابت في المستند.' }));
  store.dispatch(setOcrAppendDraft({ caseId: '105', facts: '' }));
  store.dispatch(setOcrAppendCaseSelection({ caseId: '104', search: '١٠٤' }));
  window.dispatchEvent(new Event('pagehide'));

  const restored = ocrReducer(undefined, session);
  expect(restored.generatedCase).toEqual(generatedCase);
  expect(restored.generatedCaseFingerprint).toBe(inputFingerprint);
  expect(restored.appendDrafts).toEqual({ '104': 'استلام الخطاب ثابت في المستند.', '105': '' });
  expect(restored.appendCaseSelection).toEqual({ caseId: '104', search: '١٠٤' });
  const laterPage = { caseId: '105', search: 'منى', page: 2 };
  store.dispatch(setOcrAppendCaseSelection(laterPage));
  window.dispatchEvent(new Event('pagehide'));
  expect(ocrReducer(undefined, session).appendCaseSelection).toEqual(laterPage);
  const preparingAgain = ocrReducer(restored, thunkGenerateCase.pending('prepare-2', request));
  const regenerated = ocrReducer(preparingAgain, thunkGenerateCase.fulfilled(generatedCase, 'prepare-2', request));
  expect(regenerated.appendDrafts).toEqual({});
  expect(regenerated.appendCaseSelection).toBeUndefined();
  expect(ocrReducer(restored, clearOcrSession()).appendDrafts).toEqual({});
  expect(ocrReducer(restored, clearOcrSession()).appendCaseSelection).toBeUndefined();
  expect(ocrReducer(restored, { type: 'auth/logout/pending' }).appendDrafts).toEqual({});
  expect(ocrReducer(restored, clearOcrSession()).generatedCaseFingerprint).toBeUndefined();
  expect(ocrReducer(restored, { type: 'auth/logout/pending' }).generatedCaseFingerprint).toBeUndefined();
  store.dispatch(clearOcrSession());
  window.dispatchEvent(new Event('pagehide'));
});

it('keeps text edited while an additional page is read and preserves the active review position', () => {
  const ownerId = 'lawyer-reviewing';
  const session = { type: 'auth/me/fulfilled', payload: { userId: ownerId } };
  const firstPage = { fileName: 'خطاب.jpg', fileType: 'image' as const, text: 'التاريخ الأول', imageUrl: 'data:image/jpeg;base64,eA==' };
  const newPage = { fileName: 'إيصال.jpg', fileType: 'image' as const, text: 'نص الإيصال' };
  const reviewing = ocrReducer(ocrReducer(undefined, session), setOcrResults([firstPage]));
  const edited = ocrReducer(reviewing, setOcrPageText({ pageIndex: 0, text: 'التاريخ بعد التصحيح' }));
  const completedRead = { ownerId, pages: [newPage], keepReviewPosition: true };

  const appended = ocrReducer(edited, appendOcrResults(completedRead));
  expect(appended.ocrResults).toEqual([{ ...firstPage, text: 'التاريخ بعد التصحيح' }, newPage]);
  expect(appended.reviewPosition).toEqual({ pageIndex: 0, side: 'text' });
  const idleReview = ocrReducer(edited, appendOcrResults({ ...completedRead, keepReviewPosition: false }));
  expect(idleReview.reviewPosition).toEqual({ pageIndex: 1, side: 'text' });

  const switched = ocrReducer(edited, { ...session, payload: { userId: 'lawyer-other' } });
  expect(ocrReducer(switched, appendOcrResults(completedRead)).ocrResults).toEqual([]);
});
