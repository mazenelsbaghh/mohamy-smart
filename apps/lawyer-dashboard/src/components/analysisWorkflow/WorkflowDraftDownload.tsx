import { Document, Paragraph, TextRun, AlignmentType } from 'docx';
import { usePreparedDocx } from '../../hooks/usePreparedDocx';
import { IoCloudDownloadOutline } from 'react-icons/io5';
import { AnalysisStageActionButton } from './AnalysisStageLayout';

function buildDraft(text: string) {
  return new Document({ sections: [{ children: text.split(/\r?\n/).map(line =>
    new Paragraph({ bidirectional: true, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: line, rightToLeft: true })] })) }] });
}

export default function WorkflowDraftDownload({ text, name, caseId, buildDocument = buildDraft, label = 'تنزيل المسودة Word' }: {
  text: string;
  name: string;
  caseId?: string;
  buildDocument?: (text: string) => Document;
  label?: string;
}) {
  const { download, isReady, retry, error } = usePreparedDocx(text, buildDocument);
  if (!text) return null;
  return <AnalysisStageActionButton label={error ? 'إعادة تجهيز ملف Word' : isReady ? label : 'جارٍ تجهيز ملف Word…'}
    icon={IoCloudDownloadOutline} disabled={!error && !isReady}
    onClick={error ? retry : () => download([name, caseId].filter(Boolean).join(' - ') + '.docx')} />;
}
