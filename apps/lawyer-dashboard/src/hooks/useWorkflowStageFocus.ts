import { useCallback, useLayoutEffect, useRef } from 'react';

export function useWorkflowStageFocus(active: number, isHidden: boolean) {
  const regionRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const requestedStep = useRef<number | null>(null);

  const requestFocus = useCallback((step: number) => {
    requestedStep.current = step;
  }, []);
  const cancelFocus = useCallback(() => {
    requestedStep.current = null;
  }, []);

  useLayoutEffect(() => {
    if (requestedStep.current !== active || isHidden) return;
    const frame = requestAnimationFrame(() => {
      const content = contentRef.current;
      if (!content || requestedStep.current !== active) return;
      requestedStep.current = null;
      content.focus({ preventScroll: true });

      const region = regionRef.current;
      if (!region) return;
      const viewport = window.visualViewport;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const heading = content.querySelector('h1, h2, h3') ?? content;
      if (region.getBoundingClientRect().top < viewportTop || heading.getBoundingClientRect().bottom > viewportBottom) {
        region.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [active, isHidden]);

  return { regionRef, contentRef, requestFocus, cancelFocus };
}
