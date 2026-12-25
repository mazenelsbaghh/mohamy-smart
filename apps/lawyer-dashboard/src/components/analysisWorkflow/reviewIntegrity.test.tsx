import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import JSZip from 'jszip';
import { Packer } from 'docx';
import { ReviewContext, planReview, type Server } from './reviewState';
import { useReviewedText } from './useReviewedText';
import { reviewedHtml, memoSource } from './memoReview';
import { buildDefenseMemoDocument } from './workflowDraftDocuments';

function review(...pairs: [string,string][]) {
  return {run:{id:'run',updatedAt:'v1',state:'Completed',
    report:{findings:pairs.map(([quote])=>({quote}))},
    decisions:pairs.map(([,value])=>({action:'replace',value})),
  }} as unknown as Server;
}
function Preview({source, final=false, applied}:{source:string;final?:boolean;applied?:string}) {
  const {text,preview,locked}=useReviewedText(source,final,applied);
  return <>{preview}<output>{text}</output><button disabled={locked}>اعتماد</button></>;
}

describe('review integrity', () => {
  it('keeps mixed HTML, inline formatting and both original amounts in the correct positions in Word', async () => {
    const html = '<div>دفعات<h2>المبالغ</h2><p>يناير <strong>٥</strong> آلاف</p><p>فبراير ٦ آلاف</p>ختام</div>';
    const source = memoSource(html).text;
    const plan = planReview(source, review(['٥ آلاف','٦ آلاف'],['٦ آلاف','٧ آلاف']));
    const approved = reviewedHtml(html, [plan.edits], plan.text);
    expect(approved).toContain('<strong>٦ آلاف</strong>');
    expect(memoSource(approved).text).toBe('دفعاتالمبالغ\nيناير ٦ آلاف\nفبراير ٧ آلاف\nختام\n');
    const zip = await JSZip.loadAsync(await Packer.toBuffer(buildDefenseMemoDocument(approved)));
    const xml = await zip.file('word/document.xml')!.async('text');
    const doc = new DOMParser().parseFromString(xml,'application/xml');
    expect(Array.from(doc.getElementsByTagName('w:t'), e => e.textContent).join('')).toBe('دفعاتالمبالغيناير ٦ آلاففبراير ٧ آلافختام');
    expect(xml).toContain('<w:b');
  });
  it('requires resolving an overlap and confirming repeated changes again when the source changes', () => {
    const server = review(['مبلغ ٥','٦'],['٥','٧']);
    const view = (source:string) => <ReviewContext.Provider value={server}><Preview source={source}/></ReviewContext.Provider>;
    const page = render(view('مبلغ ٥ و٥'));
    const button = screen.getByRole('button',{name:'اعتماد'});
    expect(button).toBeDisabled();
    fireEvent.click(screen.getAllByText('إلغاء هذا التصحيح والتعديل يدويًا')[0]);
    expect(screen.getByRole('status')).toHaveTextContent('مبلغ ٧ و٧');
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(button).toBeEnabled();
    page.rerender(view('مبلغ ٥ و٥ و٥'));
    expect(button).toBeDisabled();
  });
  it('does not reapply old decisions to the saved version or its next manual edit', () => {
    const server = review(['٦','٧']);
    const page = render(<ReviewContext.Provider value={server}><Preview source="٦" final/></ReviewContext.Provider>);
    expect(screen.getByRole('status')).toHaveTextContent('٦');
    page.rerender(<ReviewContext.Provider value={server}><Preview source="٦ جنيه" applied="run/v1"/></ReviewContext.Provider>);
    expect(screen.getByRole('status')).toHaveTextContent('٦ جنيه');
  });
});
