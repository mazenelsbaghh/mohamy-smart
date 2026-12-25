// The server applies the same limits to every reading request.
export const MAX_FILE_SIZE_MB = 50;
export const MAX_BATCH_PAGES = 100;
export const MAX_BATCH_FILES = 50;

/**
 * PDF pages are uploaded as images. A batch with more pages than the file limit sends the original
 * PDF files instead: the server returns one text per page in the same order either way.
 */
export function filesToUpload(pages: { file: File; sourceFile?: File }[]): File[] {
  if (pages.length <= MAX_BATCH_FILES) return pages.map(page => page.file);
  return [...new Set(pages.map(page => page.sourceFile ?? page.file))];
}
