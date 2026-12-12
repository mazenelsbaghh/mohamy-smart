import { expect, it } from 'vitest';
import clients from './clientsSlice';
import details from './thunk/thunkGetClientDetails';
import financials, { thunkGetClientTransactions as transactions } from '../clientTransactions/clientTransactionSlice';

it('keeps the current client error when a previous profile arrives late', () => {
  const first = { clientID: 'a' }, second = { clientID: 'b' };
  let state = clients(undefined, details.pending('one', first));
  state = clients(state, details.pending('two', second));
  state = clients(state, details.rejected(new Error('offline'), 'two', second));
  state = clients(state, details.fulfilled({ id: 'a' }, 'one', first));
  expect(state.detailStatus).toBe('failed');
  expect(state.clientDetails).toBeNull();
});

it('keeps the failed ledger separate from an older successful empty ledger', () => {
  const first = { clientId: 'a' }, second = { clientId: 'b' };
  let state = financials(undefined, transactions.pending('one', first));
  state = financials(state, transactions.pending('two', second));
  state = financials(state, transactions.rejected(new Error('offline'), 'two', second));
  state = financials(state, transactions.fulfilled([], 'one', first));
  expect(state.clientId).toBe('b');
  expect(state.loading).toBe('failed');
});
