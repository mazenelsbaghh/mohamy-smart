import { expect, it } from 'vitest';
import { isCurrentOffer } from './currentOffer';

it('matches by plan ID and duration and does not guess for a changed duration', () => {
  const plan = { id: 7, name:'المكتب', durationDays:7, yearlyDurationDays:360 };
  const active = { subscriptionId:7, planName:'المكتب', startDate:'2026-12-12T00:00:00Z', endDate:'2026-12-19T00:00:00Z' };
  expect(isCurrentOffer(active,plan,false)).toBe(true);
  expect(isCurrentOffer(active,plan,true)).toBe(false);
  expect(isCurrentOffer(active,{...plan,id:8},false)).toBe(false);
  expect(isCurrentOffer(active,{...plan,durationDays:14},true)).toBe(true);
});
