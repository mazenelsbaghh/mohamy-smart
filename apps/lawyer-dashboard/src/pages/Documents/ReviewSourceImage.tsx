import { useRef, useState } from 'react';
import { FileImage, ZoomIn } from 'lucide-react';
import DocumentImageViewer from '../../components/office/DocumentImageViewer';
import FormModal from '../../components/ui/form/FormModal';

export default function ReviewSourceImage({ src, name }: { src: string; name: string }) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [failedSource, setFailedSource] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);

  const closePreview = () => {
    setPreviewOpen(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };

  if (failedSource === src) {
    return (
      <div className="office-source-image-unavailable" role="status">
        <FileImage size={28} strokeWidth={1.65} aria-hidden />
        <strong>صورة الصفحة غير متاحة</strong>
        <p>تقدر تراجع النص المستخرج وتعدّله.</p>
      </div>
    );
  }

  return (
    <>
      <button ref={trigger} type="button" className="office-source-image-trigger"
        aria-label="تكبير صورة المستند" aria-haspopup="dialog" onClick={() => setPreviewOpen(true)}>
        <span aria-hidden="true"><ZoomIn size={17} />تكبير الصورة</span>
        <img src={src} alt={name} onError={() => {
          setPreviewOpen(false);
          setFailedSource(src);
        }} onLoad={({ currentTarget: image }) => {
          image.style.setProperty('--source-image-ratio', String(image.naturalWidth / image.naturalHeight));
        }} />
      </button>
      {previewOpen && (
        <FormModal isOpen title="صورة المستند" subtitle={name} appearance="office" size="4xl"
          className="office-image-preview-dialog" onClose={closePreview}>
          <div className="office-image-preview-content">
            <DocumentImageViewer src={src} name={name} autoFocus />
          </div>
        </FormModal>
      )}
    </>
  );
}
