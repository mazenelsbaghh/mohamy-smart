import { expect, it } from 'vitest';
import { drainSelection, pendingSelection, stageSelection } from '../selectionQueue';

it('retains unsent choices after failure and serializes newer edits behind an in-flight request', async () => {
  const draft = { selectedFacts:['الخطاب'], review:'{}', excludedDefenses:['1'], email:false };
  stageSelection('owner-case-version',draft);
  const key='owner-case-version';
  expect(await drainSelection(key, async () => { throw new Error('offline'); })).toBe(false);
  expect(pendingSelection(key)).toEqual(draft);
  expect(pendingSelection('another-owner-case-version')).toBeNull();
  const requests: string[][] = [];
  const flush = drainSelection(key, async next => {
    requests.push(next.selectedFacts);
    if (requests.length === 1) stageSelection(key, {...draft, selectedFacts:[]});
  });
  expect(await flush).toBe(true);
  expect(requests).toEqual([draft.selectedFacts, []]);
  expect(pendingSelection(key)).toBeNull();
});
