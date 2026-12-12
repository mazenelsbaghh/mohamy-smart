import { useEffect, useState } from 'react';
import { Packer, type Document } from 'docx';
import { saveAs } from 'file-saver';

export function usePreparedDocx(html: string, buildDocument: (html: string) => Document) {
  const [prepared, setPrepared] = useState<{ html: string; blob: Blob } | null>(null);
  const [failure, setFailure] = useState<{ html: string; message: string } | null>(null);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!html) return;
    let cancelled = false;
    // iOS requires saving directly within the click, so pack before enabling download.
    void Promise.resolve().then(() => Packer.toBlob(buildDocument(html))).then(
      (blob) => {
        if (!cancelled) {
          setPrepared({ html, blob });
          setFailure(null);
        }
      },
      () => {
        if (!cancelled) setFailure({ html, message: 'تعذّر تجهيز ملف Word. اضغط لإعادة تجهيز الملف.' });
      },
    );
    return () => { cancelled = true; };
  }, [html, buildDocument, attempt]);

  const isReady = !!html && prepared?.html === html;
  const error = failure?.html === html ? failure.message : null;
  const download = (filename = 'مذكرة_دفاع.docx') => {
    if (!isReady || !prepared) return;
    try {
      saveAs(prepared.blob, filename);
    } catch {
      setFailure({ html, message: 'تعذّر بدء التحميل. جرّب فتح الموقع في Safari أو Chrome ثم أعد المحاولة.' });
    }
  };

  return { isReady, error, download, retry: () => { setFailure(null); setAttempt(a => a + 1); } };
}
