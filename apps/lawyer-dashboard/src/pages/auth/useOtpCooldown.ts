import { useEffect, useRef, useState } from 'react';
import { normalizeDigits } from '@mohamy/shared-utils';
import type { PhoneVerificationDelivery } from '../../redux/auth/phoneVerificationDelivery';

export const otpResendSeconds = 30;
const phoneVerificationCooldownKey = 'office.phone-verification.cooldown';

export function readOtpCooldown(message: unknown) {
  if (typeof message !== 'string') return null;
  const match = normalizeDigits(message).match(/(?:خلال|الانتظار)\s+(\d+)\s+ثانية/);
  return match ? Number(match[1]) : null;
}

type PhoneVerificationAttempt = { deadline: number; delivery?: PhoneVerificationDelivery };

function readPhoneVerificationAttempt(phoneNumber?: string): PhoneVerificationAttempt | undefined {
  if (!phoneNumber) return undefined;
  try {
    const saved = JSON.parse(sessionStorage.getItem(phoneVerificationCooldownKey) || 'null');
    if (saved?.phoneNumber === phoneNumber && typeof saved.deadline === 'number' && Number.isFinite(saved.deadline)) {
      const delivery = saved.delivery;
      return {
        deadline: saved.deadline,
        delivery: typeof delivery?.codeSent === 'boolean' && typeof delivery.message === 'string'
          ? { codeSent: delivery.codeSent, message: delivery.message } : undefined,
      };
    }
  } catch { /* Storage is optional. */ }
  return undefined;
}

function writePhoneVerificationAttempt(phoneNumber: string, attempt: PhoneVerificationAttempt) {
  try {
    sessionStorage.setItem(phoneVerificationCooldownKey, JSON.stringify({ phoneNumber, ...attempt }));
  } catch { /* Storage is optional. */ }
}

export function rememberPhoneVerificationCooldown(phoneNumber: string, seconds = otpResendSeconds, delivery?: PhoneVerificationDelivery) {
  writePhoneVerificationAttempt(phoneNumber, { deadline: Date.now() + seconds * 1000, delivery });
}

function remainingSeconds(deadline: number) {
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

export function useOtpCooldown(initialSeconds = 0, phoneNumber?: string, initialDelivery?: PhoneVerificationDelivery) {
  const deadline = useRef(0);
  const [cooldown, setCooldown] = useState(() => {
    const saved = readPhoneVerificationAttempt(phoneNumber);
    return {
      remaining: saved === undefined ? initialSeconds : remainingSeconds(saved.deadline),
      hasStarted: saved !== undefined || initialSeconds > 0,
      delivery: saved?.delivery ?? initialDelivery,
    };
  });
  const running = cooldown.remaining > 0;

  useEffect(() => {
    const saved = readPhoneVerificationAttempt(phoneNumber);
    const delivery = saved?.delivery ?? initialDelivery;
    deadline.current = saved?.deadline ?? (initialSeconds > 0 ? Date.now() + initialSeconds * 1000 : 0);
    if (phoneNumber && saved === undefined && initialSeconds > 0) {
      writePhoneVerificationAttempt(phoneNumber, { deadline: deadline.current, delivery });
    }
    setCooldown({ remaining: remainingSeconds(deadline.current), hasStarted: saved !== undefined || initialSeconds > 0, delivery });
  }, [initialDelivery, initialSeconds, phoneNumber]);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const remaining = remainingSeconds(deadline.current);
      setCooldown(current => current.remaining === remaining ? current : { ...current, remaining });
    };
    const interval = window.setInterval(tick, 1000);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', tick);
    };
  }, [running]);

  function startCooldown(seconds = otpResendSeconds, delivery = cooldown.delivery) {
    deadline.current = Date.now() + seconds * 1000;
    if (phoneNumber) writePhoneVerificationAttempt(phoneNumber, { deadline: deadline.current, delivery });
    setCooldown({ remaining: seconds, hasStarted: true, delivery });
  }

  return { ...cooldown, startCooldown };
}
