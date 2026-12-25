import { useReviewedText } from './useReviewedText';
import { Document, Paragraph, TextRun, AlignmentType } from 'docx';
import { usePreparedDocx } from '../../hooks/usePreparedDocx';
import { IoCloudDownloadOutline } from 'react-icons/io5';
import { AnalysisStageActionButton } from './AnalysisStageLayout';

function buildDraft(text: string) {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  return new Document({ sections: [{
    properties: { page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1417 } } },
    children: lines.map((line, i) => {
      const heading = i === 0 || (line.length < 72 && /^(?:أولاً|ثانياً|ثالثاً|رابعاً|بناءً عليه|صحيفة|الموضوع|الطلبات|الأسانيد)/.test(line));
      return new Paragraph({ bidirectional: true, alignment: i === 0 ? AlignmentType.CENTER : AlignmentType.RIGHT,
        keepNext: heading, widowControl: true, spacing: { after: 120, line: 335 },
        children: [new TextRun({ text: line, rightToLeft: true, font: 'Arial', size: heading ? 31 : 28, bold: heading })] });
    }),
  }] });
}

type DownloadProps = {
  name: string;
  caseId?: string;
  buildDocument?: (text: string) => Document;
  label?: string;
};

export default function WorkflowDraftDownload({ text, ...props }: DownloadProps & {text:string}) {
  const reviewed = useReviewedText(text);
  return <>{reviewed.preview}<ReviewedDownload reviewed={reviewed} {...props}/></>;
}

export function ReviewedDownload({ reviewed, name, caseId, buildDocument = buildDraft, label = 'تنزيل المسودة Word' }:
  DownloadProps & {reviewed: ReturnType<typeof useReviewedText>}) {
  const { download, isReady, retry, error } = usePreparedDocx(reviewed.locked ? '' : reviewed.text, buildDocument);
  if (reviewed.locked) return null;
  return <AnalysisStageActionButton label={error ? 'إعادة تجهيز ملف Word' : isReady ? label : 'جارٍ تجهيز ملف Word…'}
    icon={IoCloudDownloadOutline} disabled={!error && !isReady}
    onClick={error ? retry : () => download([name, caseId].filter(Boolean).join(' - ') + '.docx')} />;
}
