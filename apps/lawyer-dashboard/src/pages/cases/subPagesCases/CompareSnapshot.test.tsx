import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import api from '../../../APIs/api';
import CompareSnapshot from './CompareSnapshot';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('lets the reviewer inspect a changed table in an earlier step', async () => {
  const snapshot = { id:3,caseId:'c',workflowType:'memo',label:null,currentStep:2,createdAt:'2026-12-01' };
  const row = (a:string,b:string) => '<table><tr><td>'+a+'</td><td>'+b+'</td></tr></table>';
  const outputsJson = JSON.stringify({1:row('12','3'),2:'خاتمة'});
  vi.spyOn(api,'get').mockResolvedValue({data:{data:{...snapshot,outputsJson}}});
  render(<CompareSnapshot snapshot={snapshot} current={{1:row('1','23'),2:'خاتمة'}} caseId="c"/>);
  fireEvent.click(screen.getByText('مقارنة بالحالية'));
  const select = await screen.findByRole('combobox');
  expect(select).toHaveValue('2');
  fireEvent.change(select,{target:{value:'1'}});
  expect(screen.getByText('12 │ 3')).toBeVisible();
  expect(screen.getByText('1 │ 23')).toBeVisible();
});
