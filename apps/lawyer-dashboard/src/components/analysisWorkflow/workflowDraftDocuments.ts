import DOMPurify from 'dompurify';
import {
 Document,
 Paragraph,
 TextRun,
 AlignmentType,
 BorderStyle,
 UnderlineType,
} from 'docx';

type DocxRun = { text: string; bold?: boolean; underline?: boolean };



const FONT ='Traditional Arabic';
const BODY_SIZE = 32;
const HEADING_SIZE = 36;
const LINE_SPACING = 360;


const bodyPara = (runs: { text: string; bold?: boolean; underline?: boolean }[], alignment: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.JUSTIFIED) =>
 new Paragraph({
 alignment,
 spacing: { after: 80, line: LINE_SPACING },
 children: runs.map(r => new TextRun({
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
 alignment,
 spacing: { after: spacingAfter, line: LINE_SPACING },
 children: line.map(r => new TextRun({
 text: r.text,
 bold: r.bold ?? false,
 underline: r.underline ? { type: UnderlineType.SINGLE } : undefined,
 size,
 font: FONT,
 })),
 }));
 });
 };

 const blockSelector ='p, h1, h2, h3, h4, h5, h6, hr, div, ul, ol, li';
 const blockElements = container.querySelectorAll(blockSelector);
 const blockNodes: Element[] = [];
 const pushElementBlocks = (element: Element) => {
 const tag = element.tagName.toLowerCase();
 const nestedBlocks = Array.from(element.children).filter(child => child.matches(blockSelector));
 if (tag ==='div' && nestedBlocks.length > 0) {
 nestedBlocks.forEach(pushElementBlocks);
 return;
 }
 blockNodes.push(element);
 };
 container.childNodes.forEach((node) => {
 if (node.nodeType === Node.TEXT_NODE) {
 const text = node.textContent?.trim();
 if (text) {
 const wrapper = document.createElement('p');
 wrapper.textContent = text;
 blockNodes.push(wrapper);
 }
 } else if (node.nodeType === Node.ELEMENT_NODE) {
 pushElementBlocks(node as Element);
 }
 });

 if (blockNodes.length === 0 && blockElements.length > 0) {
 blockElements.forEach((el) => blockNodes.push(el));
 }

 for (const block of blockNodes) {
 const tagName = block.tagName.toLowerCase();

 if (tagName ==='hr') {
 paragraphs.push(dividerPara());
 continue;
 }

 const isHeading = ['h1','h2','h3','h4','h5','h6'].includes(tagName);
 const textContent = block.textContent?.trim() ||'';

 if (!textContent && tagName !=='p') continue;

 if (isHeading) {
 const runs: DocxRun[] = [];
 block.childNodes.forEach((child) => {
 if (child.nodeType === Node.TEXT_NODE) {
 const t = child.textContent?.trim();
 if (t) runs.push({ text: t, bold: true });
 } else if (child.nodeType === Node.ELEMENT_NODE) {
 const el = child as Element;
 const childTag = el.tagName.toLowerCase();
 const isBold = childTag ==='strong' || childTag ==='b';
 const isUnderlined = childTag ==='u';
 runs.push({ text: el.textContent ||'', bold: isBold, underline: isUnderlined });
 }
 });
 if (runs.length > 0 && runs.some(r => r.text)) {
 const isMajorHeading = tagName ==='h1' || tagName ==='h2';
 const isCategoryHeading = tagName ==='h3';
 const headingSize = isMajorHeading ? HEADING_SIZE : tagName ==='h4' ? BODY_SIZE + 2 : BODY_SIZE;
 const headingAlignment = tagName ==='h4' ? AlignmentType.RIGHT : AlignmentType.CENTER;
 appendDocxParagraph(
 runs.map(r => ({ ...r, bold: true, underline: isMajorHeading || isCategoryHeading || r.underline })),
 headingAlignment,
 headingSize,
 120,
 );
 }
 continue;
 }

 const runs: DocxRun[] = [];
 if (tagName ==='li') {
 runs.push({ text:'- ', bold: false });
 }
 const collectRuns = (node: Node, inherited: Omit<DocxRun, 'text'> = {}) => {
 if (node.nodeType === Node.TEXT_NODE) {
 const t = node.textContent ||'';
 if (t) runs.push({ text: t, bold: inherited.bold ?? false, underline: inherited.underline });
 } else if (node.nodeType === Node.ELEMENT_NODE) {
 const el = node as Element;
 const elTag = el.tagName.toLowerCase();
 if (elTag ==='strong' || elTag ==='b') {
 el.childNodes.forEach(child => collectRuns(child, { ...inherited, bold: true }));
 } else if (elTag ==='u') {
 el.childNodes.forEach(child => collectRuns(child, { ...inherited, underline: true }));
 } else if (elTag ==='br') {
 runs.push({ text:'\n' });
 } else {
 el.childNodes.forEach(child => collectRuns(child, inherited));
 }
 }
 };
 block.childNodes.forEach(child => collectRuns(child));

 if (runs.length === 0 && textContent) {
 runs.push({ text: textContent, bold: false });
 }

 const nonEmptyRuns = runs.filter(r => r.text || r.bold);
 if (nonEmptyRuns.length > 0) {
 appendDocxParagraph(nonEmptyRuns, AlignmentType.JUSTIFIED);
 }
 }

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
  bold: options.bold ?? true,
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
 size: line.startsWith('صحيفة ') ? 34 : 30,
 spacingAfter: line.includes('وأعلنته بالآتي') || line.includes('بنـــاء عليــــه') ? 120 : 80,
 })),
 }],
 });
};

