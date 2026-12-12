import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { otpResendSeconds, rememberPhoneVerificationCooldown, useOtpCooldown } from './useOtpCooldown';

afterEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
});

it('preserves the original resend deadline and delivery notice when verification is opened again', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-09T08:00:00Z'));
  const phone = '01000000104';
  const delivery = { codeSent: false, message: 'تعذّر إرسال رمز التأكيد حاليًا.' };
  rememberPhoneVerificationCooldown(phone, otpResendSeconds, delivery);

  act(() => vi.advanceTimersByTime(12_000));
  const reopened = renderHook(() => useOtpCooldown(otpResendSeconds, phone));
  expect(reopened.result.current.remaining).toBe(18);
  expect(reopened.result.current.delivery).toEqual(delivery);
  reopened.unmount();

  act(() => vi.advanceTimersByTime(18_000));
  const expired = renderHook(() => useOtpCooldown(otpResendSeconds, phone));
  expect(expired.result.current.remaining).toBe(0);
  expect(expired.result.current.hasStarted).toBe(true);
  act(() => expired.result.current.startCooldown());
  expect(expired.result.current.remaining).toBe(otpResendSeconds);
  expired.unmount();
});

it('lets a direct visit request a code without starting a cooldown for that phone', () => {
  rememberPhoneVerificationCooldown('01100000105');
  const phone = '01000000104';
  const direct = renderHook(() => useOtpCooldown(0, phone));
  expect(direct.result.current.remaining).toBe(0);
  expect(direct.result.current.hasStarted).toBe(false);

  direct.unmount();
  const reopened = renderHook(() => useOtpCooldown(0, phone));
  expect(reopened.result.current.hasStarted).toBe(false);
  act(() => reopened.result.current.startCooldown(12));
  expect(reopened.result.current.hasStarted).toBe(true);
  expect(reopened.result.current.remaining).toBe(12);
});
