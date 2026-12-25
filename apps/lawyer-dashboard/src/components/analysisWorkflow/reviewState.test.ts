import { describe, expect, it } from 'vitest';
import { cleanFields, applyReview, type Server } from './reviewState';

describe('reviewed document export', () => {
  it('cleans the new document date and blank address only', () => {
    expect(cleanFields('الموافق / / ٢٠٢٧ مقرها بـ لم يُحدَّد في الملف، عقد ١ مارس ٢٠٢٦'))
      .toBe('الموافق / / ........ مقرها بـ ........................، عقد ١ مارس ٢٠٢٦');
  });
  it('applies decisions throughout the exported version and keeps citations by default', () => {
    const server = {run:{report:{findings:[{quote:'الأول'},{quote:'غير ثابت'},{quote:'نقض'}]},
      decisions:[{action:'replace',value:'الثاني'},{action:'omit'},{action:'confirm'}]}} as unknown as Server;
    expect(applyReview('الأول غير ثابت نقض الأول',server)).toBe('الثاني  نقض الثاني');
  });
});
