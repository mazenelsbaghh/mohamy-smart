import DOMPurify from 'dompurify';
import {
 Document,
 Paragraph,
 TextRun,
 AlignmentType,
 BorderStyle,
 UnderlineType,
} from 'docx';

type DocxRun = { text: string; italics?: boolean; bold?: boolean; underline?: boolean };



const FONT ='Traditional Arabic';
const BODY_SIZE = 32;
const HEADING_SIZE = 36;
const LINE_SPACING = 360;


const bodyPara = (runs: { text: string; bold?: boolean; underline?: boolean }[], alignment: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.JUSTIFIED) =>
 new Paragraph({
 bidirectional: true,
 alignment,
 spacing: { after: 80, line: LINE_SPACING },
 children: runs.map(r => new TextRun({
 rightToLeft: true,
 text: r.text,
 bold: r.bold ?? true,
 underline: r.underline ? { type: UnderlineType.SINGLE } : undefined,
 size: BODY_SIZE,
 font: FONT,
 })),
 });

const dividerPara = () => new Paragraph({
 spacing: { before: 200, after: 200 },
 border: { bottom: { style: BorderStyle.SINGLE, size: 1, space: 1, color:'999999' } },
 children: [],
});



export const buildDefenseMemoDocument = (html: string): Document => {
 const paragraphs: Paragraph[] = [];
 const container = document.createElement('div');
 container.innerHTML = DOMPurify.sanitize(html, {
  ALLOWED_TAGS: ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'div', 'ul', 'ol', 'li', 'strong', 'b', 'u', 'i', 'em', 'span', 'br', 'table', 'thead', 'tbody', 'tr', 'td', 'th'],
  ALLOWED_ATTR: [],
 });

 const appendDocxParagraph = (
 runs: DocxRun[],
 alignment: (typeof AlignmentType)[keyof typeof AlignmentType],
 size = BODY_SIZE,
 spacingAfter = 80,
 ) => {
 const lines: DocxRun[][] = [[]];
 runs.forEach((run) => {
 const parts = run.text.split(/\r?\n/);
 parts.forEach((part, index) => {
 if (index > 0) lines.push([]);
 if (part) lines[lines.length - 1].push({ ...run, text: part });
 });
 });

 lines
 .filter(line => line.some(run => run.text.trim()))
 .forEach(line => {
 paragraphs.push(new Paragraph({
 bidirectional: true,
 alignment,
 spacing: { after: spacingAfter, line: LINE_SPACING },
 children: line.map(r => new TextRun({
 rightToLeft: true,
 text: r.text,
 bold: r.bold ?? false,
 italics: r.italics,
 underline: r.underline ? { type: UnderlineType.SINGLE } : undefined,
 size,
 font: FONT,
 })),
 }));
 });
 };

 // Walk text nodes in document order, including mixed inline/block content.
 let runs: DocxRun[] = [];
 let heading = '';
 const flush = () => {
   if (runs.length) {
     const major = heading === 'H1' || heading === 'H2';
     const size = major ? HEADING_SIZE : heading === 'H4' ? BODY_SIZE + 2 : BODY_SIZE;
     const align = !heading ? AlignmentType.JUSTIFIED : heading === 'H4' ? AlignmentType.RIGHT : AlignmentType.CENTER;
     appendDocxParagraph(runs, align, size, heading ? 120 : 80);
     runs = [];
   }
 };
 const collect = (node: Node, style: Omit<DocxRun, 'text'> = {}) => {
   if (node instanceof Text) {
     runs.push({ text: node.data, ...style });
     return;
   }
   if (!(node instanceof Element)) return;
   const block = node.matches('p,h1,h2,h3,h4,h5,h6,hr,div,ul,ol,li,tr');
   if (block) flush();
   const previous = heading;
   if (node.matches('h1,h2,h3,h4,h5,h6')) heading = node.tagName;
   if (node.matches('hr')) paragraphs.push(dividerPara());
   if (node.matches('br')) runs.push({ text:'\n' });
   if (node.matches('li')) runs.push({ text:'- ' });
   const next = {
     bold: style.bold || !!heading || node.matches('strong,b,th'),
     underline: style.underline || node.matches('u,h1,h2,h3'),
     italics: style.italics || node.matches('i,em'),
   };
   node.childNodes.forEach(child => collect(child, next));
   if (node.matches('td,th') && node.nextElementSibling) runs.push({text:' │ '});
   if (block) flush();
   heading = previous;
 };
 container.childNodes.forEach(node => collect(node));
 flush();

 if (paragraphs.length === 0) {
 paragraphs.push(bodyPara([{ text: container.textContent ?? '' }]));
 }

 return new Document({
 sections: [{
 properties: {
 page: {
 margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
 },
 },
 children: paragraphs,
 }],
 });
};

const createDocxParagraph = (
 text: string,
 options: { align?: (typeof AlignmentType)[keyof typeof AlignmentType]; bold?: boolean; size?: number; spacingAfter?: number } = {},
) => new Paragraph({
 alignment: options.align ?? AlignmentType.JUSTIFIED,
 bidirectional: true,
 spacing: { after: options.spacingAfter ?? 80, line: 320 },
 children: [new TextRun({
  text,
  bold: options.bold ?? false,
  font: 'Arial',
  size: options.size ?? 30,
  rightToLeft: true,
 })],
});

export const buildClaimDocument = (text: string) => {
 const lines = text
 .split('\n')
 .map((line) => line.trim())
 .filter(Boolean);

 return new Document({
 sections: [{
 properties: {
 page: {
 size: { width: 12191, height: 17123 },
 margin: { top: 567, right: 1134, bottom: 425, left: 2268 },
 },
 },
 children: lines.map((line) => createDocxParagraph(line, {
 align: line.includes('وأعلنته بالآتي') || line.includes('بنـــاء عليــــه') || line.startsWith('صحيفة ')
 ? AlignmentType.CENTER
 : line.includes('ولأجل العلم')
 ? AlignmentType.LEFT
 : AlignmentType.JUSTIFIED,
 bold: line.startsWith('صحيفة ') || ['وأعلنته بالآتي','بناء عليه','السند القانوني','أحكام محكمة النقض','أحكام قضائية'].includes(line),
 size: line.startsWith('صحيفة ') ? 34 : 30,
 spacingAfter: line.includes('وأعلنته بالآتي') || line.includes('بنـــاء عليــــه') ? 120 : 80,
 })),
 }],
 });
};

