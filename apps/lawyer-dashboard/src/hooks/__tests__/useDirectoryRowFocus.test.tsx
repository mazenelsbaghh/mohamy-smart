import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDirectoryRowFocus } from '../useDirectoryRowFocus';

function addBrowserGeometry(element: HTMLElement | null) {
  if (!element) return;
  // JSDOM supports focus without layout or scrolling.
  const bounds = new DOMRect(0, 0, 80, 44);
  element.getClientRects = () => Object.assign([bounds], {
    item: (index: number) => index === 0 ? bounds : null,
  });
  element.scrollIntoView = () => {};
}

function Directory({ loaded, hasRow = true }: { loaded: boolean; hasRow?: boolean }) {
  const directory = useRef<HTMLDivElement>(null);
  useDirectoryRowFocus(directory, 'back-from-case', loaded ? 'a[data-case-open]' : undefined);
  return (
    <>
      <button type="button">فتح قضية جديدة</button>
      <div ref={element => {
        directory.current = element;
        addBrowserGeometry(element);
      }} tabIndex={-1} role="region" aria-label="قائمة القضايا" style={{ visibility: 'visible' }}>
        {loaded && hasRow && <a data-case-open href="/cases/104" ref={addBrowserGeometry} style={{ visibility: 'visible' }}>فتح القضية</a>}
      </div>
    </>
  );
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it.each([
  { hasRow: true, userMovedFocus: true, expected: 'the new-case action' },
  { hasRow: true, userMovedFocus: false, expected: 'the previously opened record' },
  { hasRow: false, userMovedFocus: true, expected: 'the new-case action after a record disappears' },
  { hasRow: false, userMovedFocus: false, expected: 'the directory when the previous record disappears' },
])('keeps focus on $expected when the directory finishes loading', async ({ hasRow, userMovedFocus }) => {
  const { rerender } = render(<Directory loaded={false} />);
  const action = screen.getByRole('button', { name: 'فتح قضية جديدة' });
  if (userMovedFocus) action.focus();

  rerender(<Directory loaded hasRow={hasRow} />);
  await act(async () => { await vi.runAllTimersAsync(); });

  const destination = hasRow
    ? screen.getByRole('link', { name: 'فتح القضية' })
    : screen.getByRole('region', { name: 'قائمة القضايا' });
  expect(userMovedFocus ? action : destination).toHaveFocus();
});
