import { forgotPasswordRequestSchema } from '../../validations/forgotPasswordSchema';

const recoverySessionKey = 'office.password-recovery';
const recoveryCodeLifetimeMs = 5 * 60 * 1000;

type PasswordRecoverySession = {
  phoneNumber: string;
  message: string;
  resendAt: number;
  expiresAt: number;
};

export function readPasswordRecoverySession(): PasswordRecoverySession | null {
  try {
    const saved: Partial<PasswordRecoverySession> | null = JSON.parse(sessionStorage.getItem(recoverySessionKey) ?? 'null');
    const phone = forgotPasswordRequestSchema.safeParse({ phoneNumber: saved?.phoneNumber });
    if (!phone.success || !saved || typeof saved.message !== 'string' ||
      typeof saved.resendAt !== 'number' || !Number.isFinite(saved.resendAt) ||
      typeof saved.expiresAt !== 'number' || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) {
      return null;
    }
    return { phoneNumber: phone.data.phoneNumber, message: saved.message, resendAt: saved.resendAt, expiresAt: saved.expiresAt };
  } catch {
    return null;
  }
}

function savePasswordRecoverySession(attempt: PasswordRecoverySession) {
  try {
    sessionStorage.setItem(recoverySessionKey, JSON.stringify(attempt));
  } catch {
    // The current tab can finish recovery even when storage is unavailable.
  }
}

export function rememberPasswordRecovery(phoneNumber: string, message: string, resendSeconds: number) {
  const now = Date.now();
  savePasswordRecoverySession({
    phoneNumber, message, resendAt: now + resendSeconds * 1000, expiresAt: now + recoveryCodeLifetimeMs,
  });
}

export function rememberRecoveryResendDelay(phoneNumber: string, seconds: number) {
  const pending = readPasswordRecoverySession();
  if (pending?.phoneNumber === phoneNumber) {
    savePasswordRecoverySession({ ...pending, resendAt: Date.now() + seconds * 1000 });
  }
}

export function clearPasswordRecoverySession() {
  try {
    sessionStorage.removeItem(recoverySessionKey);
  } catch {
    // Storage may be unavailable in this browser.
  }
}
