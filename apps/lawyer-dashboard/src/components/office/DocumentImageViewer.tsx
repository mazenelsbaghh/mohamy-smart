import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { OfficeButton } from './OfficeUI';
import './DocumentImageViewer.css';

const minZoom = 100;
const maxZoom = 200;
const zoomStep = 50;

function viewportCenter(viewport: HTMLDivElement) {
  const bounds = viewport.getBoundingClientRect();
  return {
    x: bounds.left + viewport.clientLeft + viewport.clientWidth / 2,
    y: bounds.top + viewport.clientTop + viewport.clientHeight / 2,
  };
}

export default function DocumentImageViewer({ src, name, autoFocus }: {
  src: string;
  name: string;
  autoFocus?: boolean;
}) {
  const [zoom, setZoom] = useState(minZoom);
  const [imageRatio, setImageRatio] = useState(0);
  const [quarterTurns, setQuarterTurns] = useState(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const zoomAnchor = useRef<{ x: number; y: number } | null>(null);
  const hintId = useId();
  const rotated = quarterTurns !== 0;
  const swapsSides = quarterTurns % 2 !== 0;
  const focusPreview = useCallback((viewport: HTMLDivElement | null) => {
    viewportRef.current = viewport;
    if (autoFocus) viewport?.focus({ preventScroll: true });
  }, [autoFocus]);

  const changeZoom = (delta: number) => {
    const nextZoom = Math.max(minZoom, Math.min(zoom + delta, maxZoom));
    if (nextZoom === zoom) return;

    const viewport = viewportRef.current;
    const page = pageRef.current?.getBoundingClientRect();
    if (viewport && page?.width && page.height) {
      const center = viewportCenter(viewport);
      zoomAnchor.current = { x: (center.x - page.left) / page.width, y: (center.y - page.top) / page.height };
    }
    setZoom(nextZoom);
  };

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    zoomAnchor.current = null;
    const viewport = viewportRef.current;
    const page = pageRef.current?.getBoundingClientRect();
    if (!anchor || !viewport || !page) return;

    const center = viewportCenter(viewport);
    viewport.scrollBy({
      left: page.left + anchor.x * page.width - center.x,
      top: page.top + anchor.y * page.height - center.y,
      behavior: 'instant',
    });
  }, [zoom]);

  const rotate = () => {
    setQuarterTurns(turns => (turns + 1) % 4);
    viewportRef.current?.scrollTo({ top: 0, left: 0 });
  };

  return (
    <div className="office-image-preview" dir="rtl">
      <div className="office-image-preview-controls">
        <OfficeButton secondary icon={ZoomIn} disabled={zoom === maxZoom}
          onClick={() => changeZoom(zoomStep)}>تكبير</OfficeButton>
        <OfficeButton secondary icon={ZoomOut} disabled={zoom === minZoom}
          onClick={() => changeZoom(-zoomStep)}>تصغير</OfficeButton>
        <OfficeButton secondary icon={RotateCw} aria-label="تدوير الصورة" disabled={!imageRatio} onClick={rotate}>
          تدوير
        </OfficeButton>
        <output>{(zoom / 100).toLocaleString('ar-EG', { style: 'percent' })}</output>
      </div>
      {zoom > minZoom && <p id={hintId} className="office-image-preview-hint">حرّك الصورة لقراءة باقي الصفحة.</p>}
      <div ref={focusPreview} className="office-image-preview-viewport" role="region" aria-label="معاينة الصورة"
        aria-describedby={zoom > minZoom ? hintId : undefined} tabIndex={0}>
        <div ref={pageRef} className="office-image-preview-page" data-rotated={rotated} style={{
          width: `${zoom}%`,
          aspectRatio: rotated ? (swapsSides ? 1 / imageRatio : imageRatio) : undefined,
        }}>
          <img src={src} alt={name} onLoad={({ currentTarget }) => {
            const { naturalWidth, naturalHeight } = currentTarget;
            if (naturalWidth && naturalHeight) setImageRatio(naturalWidth / naturalHeight);
          }} style={rotated ? {
            width: swapsSides ? `${imageRatio * 100}%` : undefined,
            transform: `translate(-50%, -50%) rotate(${quarterTurns * 90}deg)`,
          } : undefined} />
        </div>
      </div>
    </div>
  );
}
