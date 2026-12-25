import { describe, expect, it } from 'vitest';
import {clearSaved,draftKey,extraLines,readDraft,renderDocument,storeDraft,textLines} from './draftMemory';

describe('office drafts',()=>{
  it('isolates unsaved changes and ignores older save acknowledgements',()=>{
    const key = draftKey('a','file',1,'draft');
    expect(storeDraft(key,'new')).toBe(true);
    clearSaved(key,'old');
    expect(readDraft(key)).toBe('new');
    expect(readDraft(draftKey('b','file',1,'draft'))).toBeNull();
    expect(readDraft(draftKey('a','file',2,'draft'))).toBeNull();
    clearSaved(key,'new');
    expect(readDraft(key)).toBeNull();
    expect(storeDraft(draftKey(undefined,'file',1,'draft'),'private')).toBe(false);
  });
  it('preserves duplicate paragraphs in the comparison',()=>{
    expect(extraLines(textLines('<p>طلب</p><p>طلب</p><div>نص</div>'),['طلب'])).toEqual(['طلب','نص']);
  });
  it('recognizes plain and HTML headings without changing their text',()=>{
    for (const raw of ['الطلبات\nمثال','<p>الطلبات</p><p>مثال</p>']) {
      const html=renderDocument(raw);
      expect(html).toContain('paper-title');
      expect(textLines(html)).toEqual(textLines(raw));
    }
    expect(renderDocument('<script>bad()</script>الوقائع')).not.toContain('script');
  });
});

it('distinguishes redistributed amounts in adjacent cells', () => {
  const row = (a:string,b:string) => textLines('<table><tr><td>'+a+'</td><td>'+b+'</td></tr></table>');
  expect(extraLines(row('12','3'),row('1','23'))).toEqual(['12 │ 3']);
});
