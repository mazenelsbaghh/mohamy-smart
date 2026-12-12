import type { TOcrPersistedResult } from './ocrSlice';

export function reviewedDocumentName(page: TOcrPersistedResult) {
  return page.fileType === 'pdf-page' ? page.fileName?.replace(/_page_\d+\.png$/i, '.pdf') : page.fileName;
}

export function reviewedCaseDocuments(results: readonly TOcrPersistedResult[]) {
  let previewBudget = 11_000_000;
  return results.filter(page => page.text.trim()).map(page => {
    // Preserve reviewed text even if the source preview is unavailable or exceeds the request budget.
    const candidate = page.imageUrl?.startsWith('data:image/jpeg;base64,') ? page.imageUrl.slice(23) : undefined;
    const previewJpeg = candidate && candidate.length <= Math.min(500_000, previewBudget) ? candidate : undefined;
    previewBudget -= previewJpeg?.length ?? 0;
    return {
      title: (reviewedDocumentName(page) || 'مستند القضية').slice(0, 220),
      fileType: page.fileType === 'word' ? 'word' : page.fileType === 'pdf-page' ? 'pdf-page' : 'image',
      text: page.text.trim(),
      pageNumber: page.pageNumber,
      totalPages: page.totalPages,
      previewJpeg,
    };
  });
}
