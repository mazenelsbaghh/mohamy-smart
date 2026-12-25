import usePageTitle from '../../hooks/usePageTitle';
import { ArrowLeft } from 'lucide-react';
import { normalizeDigits } from '@mohamy/shared-utils';
import { phoneSchema } from '@mohamy/shared-validations';
import AccountCodeField from './AccountCodeField';
import type { SignUpDetails } from './SignUp';
import type { PhoneVerificationDelivery } from '../../redux/auth/phoneVerificationDelivery';
import { verifyOtpSchema, type TVerifyOtpSchema } from '../../validations/forgotPasswordSchema';
import { planSelection } from './planSelection';
import { otpResendSeconds, readOtpCooldown, useOtpCooldown } from './useOtpCooldown';
import { useAuthRequestScope } from './useAuthRequestScope';
import { useRef, useState } from 'react';

import { zodResolver } from"@hookform/resolvers/zod";
import { useForm, Controller } from"react-hook-form";
import { Link, useNavigate, useLocation } from"react-router-dom";
import { sileo } from"sileo";
import { useAppDispatch, useAppSelector } from"../../hooks/reduxHooks";
import thunkRequestPhoneVerification from"../../redux/auth/thunk/thunkRequestPhoneVerification";
import thunkVerifyPhoneNumber from"../../redux/auth/thunk/thunkVerifyPhoneNumber";

const VerifyPhone = () => {
  usePageTitle('تأكيد رقم الموبايل');
 const dispatch = useAppDispatch();
 const navigate = useNavigate();
 const { loading, pendingVerificationPhone } = useAppSelector((s) => s.auth);
 const location = useLocation();
 const plan = planSelection(location.search);
 const requestScope = useAuthRequestScope();
 const activeRequest = useRef(false);
 const [resendError, setResendError] = useState<string | null>(null);
 const [isSendingCode, setIsSendingCode] = useState(false);

 const phoneFromQuery = new URLSearchParams(location.search).get('phone');
 const phone = phoneSchema.safeParse(normalizeDigits((phoneFromQuery ?? pendingVerificationPhone).trim()));
 const phoneNumber = phone.success ? phone.data : '';
 const initialCooldown = location.state?.cooldown ?? 0;
 const initialDelivery = (location.state as { delivery?: PhoneVerificationDelivery } | null)?.delivery;
 const { remaining, hasStarted, delivery, startCooldown } = useOtpCooldown(initialCooldown, phoneNumber || undefined, initialDelivery);
 const deliveryWarning = resendError ?? (delivery?.codeSent ? null : delivery?.message);
 const resendLabel = hasStarted ? 'إعادة إرسال الرمز' : 'إرسال الرمز';

 const form = useForm<TVerifyOtpSchema>({
 resolver: zodResolver(verifyOtpSchema),
 defaultValues: { code:'' },
 });

 const onSubmit = async (data: TVerifyOtpSchema) => {
 if (activeRequest.current || !phoneNumber) return;
 const signal = requestScope.current?.signal;
 activeRequest.current = true;
 setResendError(null);
 try {
 const message = await dispatch(thunkVerifyPhoneNumber({ phoneNumber, code: data.code }, { signal })).unwrap();
 if (signal?.aborted) return;
 sileo.success({ title: message });
 navigate('/auth/login' + (plan ? '?' + plan : ''), {
   replace: true, state: { from: location.state?.from, verifiedPhone: phoneNumber },
 });
 } catch (message) {
 if (!signal?.aborted) {
  form.setError('code', {
   type: 'server',
   message: typeof message === 'string' ? message : 'تعذّر التحقق من الرمز. حاول مرة أخرى.',
  }, { shouldFocus: true });
 }
 } finally {
 activeRequest.current = false;
 }
 };

 const handleResend = async () => {
 if (activeRequest.current || remaining > 0 || !phoneNumber) return;
 const signal = requestScope.current?.signal;
 activeRequest.current = true;
 setIsSendingCode(true);
 setResendError(null);
 try {
 const attempt = await dispatch(thunkRequestPhoneVerification({ phoneNumber }, { signal })).unwrap();
 if (signal?.aborted) return;
 form.reset();
 startCooldown(readOtpCooldown(attempt.message) ?? otpResendSeconds, attempt);
 } catch (message) {
 if (signal?.aborted) return;
 setResendError(typeof message === 'string' ? message : 'تعذّر إعادة إرسال الرمز. حاول مرة أخرى.');
 const cooldown = readOtpCooldown(message);
 if (cooldown !== null) startCooldown(cooldown);
 } finally {
 setIsSendingCode(false);
 activeRequest.current = false;
 }
 };

 const isVerifyingCode = form.formState.isSubmitting;
 const busy = loading === 'pending' || isVerifyingCode || isSendingCode;
 const submitCode = form.handleSubmit(onSubmit);
 const cameFromLogin = typeof location.state?.from === 'string';
 const editPhoneUrl = (cameFromLogin ? '/auth/login' : '/auth/sign-up') + (plan ? '?' + plan : '');
 const signUpDetails = (location.state as { signUpDetails?: SignUpDetails } | null)?.signUpDetails;

 if (!phoneNumber) {
   const query = plan ? '?' + plan : '';
   return <>
     <h1>تأكيد رقم الموبايل</h1>
     <p className="subtitle">افتح تسجيل الدخول عشان تطلب رمز للرقم اللي سجلت بيه.</p>
     <Link className="cta" to={'/auth/login' + query} replace state={{ from: location.state?.from }}>
       تسجيل الدخول<ArrowLeft size={17} strokeWidth={1.65} aria-hidden/>
     </Link>
     <p className="office-recovery-links"><Link to={'/auth/sign-up' + query} replace>إنشاء حساب جديد</Link></p>
   </>;
 }

 return (
  <>
   <header>
    <h1>أدخل رمز التحقق</h1>
    <p className="subtitle" role="status">
     {delivery?.codeSent ? 'أرسلنا الرمز إلى ' : 'رقم الموبايل '}<bdi>{phoneNumber}</bdi>
    </p>
    {deliveryWarning && <p className="office-account-status" data-tone="warning" role="alert">{deliveryWarning}</p>}
   </header>
   <form onSubmit={submitCode} noValidate>
    <Controller name="code" control={form.control} render={({ field, fieldState }) => (
     <AccountCodeField name={field.name} value={field.value} inputRef={field.ref} readOnly={busy}
      onChange={code => { form.clearErrors('code'); field.onChange(code); }}
      onInvalidPaste={message => form.setError('code', { type: 'clipboard', message })}
      onComplete={() => { if (!busy) void submitCode(); }} error={fieldState.error?.message} />
    )}/>
    <button className="cta" type="submit" disabled={busy}>
     {isVerifyingCode ? 'جارٍ التحقق…' : 'تأكيد الهاتف'}<ArrowLeft size={17} strokeWidth={1.65} aria-hidden/>
    </button>
   </form>
   <div className="office-recovery-links">
    <Link to={editPhoneUrl} replace={!cameFromLogin && Boolean(signUpDetails)}
      state={cameFromLogin ? { from: location.state.from, phoneToEdit: phoneNumber } : signUpDetails && { signUpDetails }}>
     تعديل رقم الموبايل
    </Link>
    <button type="button" disabled={busy || remaining > 0} onClick={() => void handleResend()}>
     {isSendingCode ? 'جارٍ إرسال الرمز…' : remaining > 0 ? `${resendLabel} (${remaining.toLocaleString('ar-EG')} ثانية)` : resendLabel}
    </button>
   </div>
  </>
 );
};

export default VerifyPhone;
