import { expect, it } from 'vitest';
import { filesToUpload } from './documentBatch';

const file = (name: string) => new File(['x'], name);
const pagesOf = (sourceFile: File, count: number) => Array.from({ length: count }, (_, index) => ({ file: file(`${index}.png`), sourceFile }));

it('uploads page images, and the original PDFs once the pages pass the file limit', () => {
  const [first, second, photo] = [file('1.pdf'), file('2.pdf'), file('photo.jpg')];
  const small = pagesOf(first, 50);
  expect(filesToUpload(small)).toEqual(small.map(page => page.file));
  expect(filesToUpload([...pagesOf(first, 40), { file: photo }, ...pagesOf(second, 30)])).toEqual([first, photo, second]);
});
