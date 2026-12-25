import { afterEach, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import api from '../../APIs/api';
import lawyers from '../../redux/lawyers/lawyersSlice';
import reports from '../../redux/reports/reportsSlice';
import fetchStats from '../../redux/reports/thunk/fetchLawyerCasesStats';
import fetchLawyers from '../../redux/lawyers/thunk/fetchLawyers';
import Lawyers from './Lawyers';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const createStore = () => configureStore({reducer:{lawyers,reports}});
const result = (name:string) => ({data:{data:{items:[{
  id:'account', userId:'account', lawyerId:'profile', fullName:name, isActive:true, casesCount:3,
}],totalCount:1,totalPages:1}}});

it('keeps the newest stats even when the previous search finishes later',async()=>{
  const store = createStore();
  let finish!: (value:ReturnType<typeof result>)=>void;
  const previous = new Promise<ReturnType<typeof result>>(resolve=>{finish=resolve;});
  vi.spyOn(api,'get').mockReturnValueOnce(previous).mockResolvedValueOnce(result('نادر'));
  const pending = store.dispatch(fetchStats({search:'عمر'}));
  await store.dispatch(fetchStats({search:'نادر'}));
  finish(result('عمر'));
  await pending;
  expect(store.getState().reports.lawyerCasesStats?.items[0].fullName).toBe('نادر');
});

it('clears actionable results when the search fails',async()=>{
  const store = createStore();
  vi.spyOn(api,'get').mockResolvedValueOnce(result('عمر')).mockRejectedValueOnce(new Error('Offline'));
  await store.dispatch(fetchLawyers({search:'عمر'}));
  expect(store.getState().lawyers.list).toHaveLength(1);
  await store.dispatch(fetchLawyers({search:'نادر'}));
  expect(store.getState().lawyers.list).toHaveLength(0);
  expect(store.getState().lawyers.error).toBeTruthy();
});

function DetailRoute() { return <div>{useParams().id}</div>; }

it('opens the user account from a statistics row, even with a distinct lawyer profile ID', async()=>{
  const user = userEvent.setup();
  vi.spyOn(api,'get').mockResolvedValueOnce({data:{data:{totalLawyers:1}}})
    .mockResolvedValueOnce(result('عمر')).mockResolvedValueOnce(result('نادر'));
  render(<Provider store={createStore()}><MemoryRouter initialEntries={['/lawyers']}>
    <Routes><Route path="/lawyers" element={<Lawyers/>}/><Route path="/lawyers/:id" element={<DetailRoute/>}/></Routes>
  </MemoryRouter></Provider>);
  fireEvent.click(await screen.findByText('إحصائيات القضايا'));
  await user.click(await screen.findByText('نادر'));
  expect(await screen.findByText('account')).toBeInTheDocument();
});
