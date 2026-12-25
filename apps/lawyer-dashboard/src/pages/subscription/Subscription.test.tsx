import { afterEach, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../APIs/api';
import subscription from '../../redux/subscription/subscriptionSlice';
import auth from '../../redux/auth/authSlice';
import Subscription from './Subscription';
import thunkAuthMe from '../../redux/auth/thunk/thunkAuthMe';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each([7,30,90])('checks the active plan before a %i day checkout and requires confirmation after retry', async days => {
  const store = configureStore({reducer:{subscription, auth}});
  store.dispatch({type:thunkAuthMe.fulfilled.type,payload:{profileId:'p1',userId:'u1'}});
  const plan = {id:7,name:'باقة المكتب',price:125,durationDays:days,features:'مستندات',aiRequestsLimit:50};
  const active = {subscriptionId:3,planName:'البداية',isActive:true,endDate:'2030-01-30T00:00:00Z'};
  let offline=true;
  vi.spyOn(api,'get').mockImplementation(async url => {
    if(url==='/office/access') return {data:{data:{required:true,included:true,aiUntil:active.endDate}}};
    if(url==='/Subscription') return {data:{data:[plan,{...plan,id:8,name:'مكتب مستقل',product:'Office'}]}};
    if(offline) {offline=false;throw new Error('Offline');}
    return {data:{data:active}};
  });
  const pay = vi.spyOn(api,'post').mockRejectedValue(new Error('Offline'));
  render(<Provider store={store}><MemoryRouter initialEntries={['/subscription?plan=7&cycle=monthly']}><Subscription/></MemoryRouter></Provider>);
  await screen.findByText('إعادة التحقق');
  expect(screen.queryByText('مكتب مستقل')).toBeNull();
  expect(screen.getByText('اشترك الآن')).toBeDisabled();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByText('إعادة التحقق'));
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('125 ج.م / ' + days + ' يوم');
  fireEvent.click(screen.getByText('بطاقة ائتمان'));
  expect(screen.getByText('متابعة الدفع')).toBeDisabled();
  expect(pay).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByText('متابعة الدفع'));
  await waitFor(() => expect(pay).toHaveBeenCalledTimes(1));
  expect(pay.mock.calls[0][2]?.params).toEqual({subscriptionId:7,expectedPrice:125,expectedDays:days,billingCycle:'monthly',paymentMethod:'card'});
});
