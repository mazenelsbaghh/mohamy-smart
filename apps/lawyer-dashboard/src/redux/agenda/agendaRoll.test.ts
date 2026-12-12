import { expect, it } from 'vitest';
import agenda from './agendaSlice';
import getRoll from './thunk/thunkGetAgendaRoll';

it('keeps the selected day in error when a previous day returns late', () => {
  const monday = { date: '2026-12-07' };
  const tuesday = { date: '2026-12-08' };
  let state = agenda(undefined, getRoll.pending('monday', monday));
  state = agenda(state, getRoll.pending('tuesday', tuesday));
  state = agenda(state, getRoll.rejected(new Error('offline'), 'tuesday', tuesday));
  state = agenda(state, getRoll.fulfilled([], 'monday', monday));
  expect(state.rollLoading).toBe('failed');
  expect(state.rollDate).toBe(tuesday.date);
  state = agenda(state, getRoll.pending('retry', tuesday));
  state = agenda(state, getRoll.fulfilled([], 'retry', tuesday));
  expect(state.rollLoading).toBe('succeeded');
});
