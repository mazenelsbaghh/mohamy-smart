import { useRef } from 'react';

export function useOfficeSectionNavigation() {
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const selectedItemRef = useRef<HTMLButtonElement>(null);
  const detailsHeadingRef = useRef<HTMLHeadingElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);

  function showDetails() {
    requestAnimationFrame(() => {
      const backButton = backButtonRef.current;
      if (!backButton?.getClientRects().length) return;
      detailsHeadingRef.current?.focus({ preventScroll: true });
      backButton.scrollIntoView({ block: 'start' });
    });
  }

  function returnToList() {
    const target = selectedItemRef.current ?? listHeadingRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }

  return { listHeadingRef, selectedItemRef, detailsHeadingRef, backButtonRef, showDetails, returnToList };
}
