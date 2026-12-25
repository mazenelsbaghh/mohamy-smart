import { useRef, useEffect, useState } from 'react';

export function useOfficeSectionNavigation() {
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const selectedItemRef = useRef<HTMLButtonElement>(null);
  const detailsHeadingRef = useRef<HTMLHeadingElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);

  // Reading a section must never start an analysis or switch an editable record.
  const [reading, setReading] = useState<string>();
  useEffect(() => {
    let frame = 0;
    function scan() {
      frame = 0;
      const root = listHeadingRef.current?.closest('.office-contract-reader, .office-memo-defense');
      if (!root || root.querySelector('textarea:focus, input:focus')) return;
      const articles = Array.from(root.querySelectorAll<HTMLElement>('[data-reading-id]'));
      const atBottom = window.scrollY > 0 && window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      const current = atBottom ? articles.at(-1) : articles.find(a => a.getBoundingClientRect().bottom > Math.min(innerHeight * .32, 210));
      if (!current) return;
      const id = current.dataset.readingId;
      setReading(id);
      const link = Array.from(root.querySelectorAll<HTMLElement>('[data-reading-link]')).find(el => el.dataset.readingLink === id);
      const list = link?.closest<HTMLElement>('ol, .office-memo-choices');
      if (!link || !list || list.scrollHeight <= list.clientHeight || list.contains(document.activeElement)) return;
      const row = link.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      if (row.top < box.top || row.bottom > box.bottom) list.scrollTop += row.top - box.top;
    }
    const scroll = () => { if (!frame) frame = requestAnimationFrame(scan); };
    window.addEventListener('scroll', scroll, {passive:true});
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll',scroll); };
  }, []);

  function showDetails() {
    setReading(undefined);
    requestAnimationFrame(() => {
      const backButton = backButtonRef.current;
      const heading = detailsHeadingRef.current;
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView({ block: backButton?.getClientRects().length ? 'start' : 'nearest' });
    });
  }

  function returnToList() {
    const root = listHeadingRef.current?.closest('.office-contract-reader, .office-memo-defense');
    const entry = reading && root ? Array.from(root.querySelectorAll<HTMLElement>('[data-reading-link]'))
      .find(el => el.dataset.readingLink === reading) : null;
    const target = (entry?.matches('button') ? entry : entry?.querySelector('button')) ??
      selectedItemRef.current ?? listHeadingRef.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }

  return { reading, listHeadingRef, selectedItemRef, detailsHeadingRef, backButtonRef, showDetails, returnToList };
}
