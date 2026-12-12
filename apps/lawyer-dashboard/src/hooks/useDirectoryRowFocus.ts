import { useEffect, useRef, type RefObject } from 'react';

export function useDirectoryRowFocus(
  directoryRef: RefObject<HTMLElement | null>,
  locationKey: string,
  targetSelector?: string,
  fallbackSelector?: string,
) {
  const restoredLocationKey = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!targetSelector || restoredLocationKey.current === locationKey) return;
    const directory = directoryRef.current;
    if (!directory) return;

    const finish = () => {
      restoredLocationKey.current = locationKey;
      observer.disconnect();
    };

    const restoreRow = () => {
      if (restoredLocationKey.current === locationKey) return;
      const focused = document.activeElement;
      if (focused && focused !== document.body && focused !== document.documentElement) {
        finish();
        return;
      }
      const primaryRow = directory.querySelector<HTMLElement>(targetSelector);
      const canUsePrimary = primaryRow && primaryRow.getClientRects().length > 0 && getComputedStyle(primaryRow).visibility === 'visible';
      const row = !canUsePrimary && fallbackSelector
        ? directory.querySelector<HTMLElement>(fallbackSelector) ?? primaryRow
        : primaryRow;
      const target = row ?? directory;
      if (!target.getClientRects().length || getComputedStyle(target).visibility !== 'visible') return;
      target.focus({ preventScroll: true });
      if (document.activeElement !== target) return;
      const visibleAnchor = row
        ? row.closest('tr') ?? row
        : directory.querySelector('input[type="search"], h2') ?? directory;
      visibleAnchor.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      finish();
    };

    const observer = new MutationObserver(restoreRow);
    observer.observe(directory, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
    restoreRow();
    const frame = requestAnimationFrame(restoreRow);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [directoryRef, targetSelector, fallbackSelector, locationKey]);
}
