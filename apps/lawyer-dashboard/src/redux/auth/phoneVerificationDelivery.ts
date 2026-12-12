export type PhoneVerificationDelivery = { codeSent: boolean; message: string };

export type PhoneVerificationResponse = {
  message?: string | null;
  meta?: { verificationCodeSent?: boolean } | null;
  data?: unknown;
};

export function readPhoneVerificationDelivery(response: PhoneVerificationResponse): PhoneVerificationDelivery {
  const message = response.message || (typeof response.data === 'string' ? response.data : '')
    || 'لم يتأكد إرسال رمز التحقق. يمكنك طلب رمز جديد.';
  const codeSent = response.meta?.verificationCodeSent
    ?? /^(?:تم إرسال (?:رمز|الرمز)|تم إنشاء الحساب وإرسال رمز)/.test(message);
  return { codeSent, message };
}
