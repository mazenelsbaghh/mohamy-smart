import usePageTitle from '../../hooks/usePageTitle';
import { normalizeDigits } from '@mohamy/shared-utils';
import { ArrowLeft, Phone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { sileo } from 'sileo';
import AccountCodeField from './AccountCodeField';
import AccountField from './AccountField';
import AccountPasswordFields from './AccountPasswordFields';
import { planSelection } from './planSelection';
import {
  clearPasswordRecoverySession, readPasswordRecoverySession, rememberPasswordRecovery, rememberRecoveryResendDelay,
} from './passwordRecoverySession';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import { resetRecoveryState, resumePasswordRecovery } from '../../redux/auth/authSlice';
import thunkForgotPassword from '../../redux/auth/thunk/thunkForgotPassword';
import thunkVerifyOtp from '../../redux/auth/thunk/thunkVerifyOtp';
import thunkResetPassword from '../../redux/auth/thunk/thunkResetPassword';
import { otpResendSeconds, readOtpCooldown, useOtpCooldown } from './useOtpCooldown';
import { useAuthRequestScope } from './useAuthRequestScope';
import {
  forgotPasswordRequestSchema,
  resetPasswordSchema,
  verifyOtpSchema,
  type TForgotPasswordRequestSchema,
  type TResetPasswordSchema,
  type TVerifyOtpSchema,
} from '../../validations/forgotPasswordSchema';

const recoverySteps = [
  ['request', 'رقم الموبايل'],
  ['verify', 'رمز التحقق'],
  ['reset', 'كلمة المرور'],
] as const;

export default function ForgotPassword() {
  usePageTitle('استعادة الحساب');
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const plan = planSelection(useLocation().search);
  const loginUrl = '/auth/login' + (plan ? '?' + plan : '');
  const { loading, recoveryStep, recoveryPhone, recoveryMessage } = useAppSelector(state => state.auth);
  const [savedRecovery] = useState(() => {
    const pending = readPasswordRecoverySession();
    return pending && { ...pending, resendSeconds: Math.max(0, Math.ceil((pending.resendAt - Date.now()) / 1000)) };
  });
  const { remaining, startCooldown } = useOtpCooldown(savedRecovery?.resendSeconds);
  const requestScope = useAuthRequestScope();
  const verifiedCode = useRef('');
  const requestPending = useRef(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [editingPhone, setEditingPhone] = useState(false);

  useEffect(() => {
    if (savedRecovery) {
      dispatch(resumePasswordRecovery(savedRecovery));
    } else {
      clearPasswordRecoverySession();
      dispatch(resetRecoveryState());
    }
    return () => { dispatch(resetRecoveryState()); };
  }, [dispatch, savedRecovery]);

  const requestForm = useForm<TForgotPasswordRequestSchema>({
    resolver: zodResolver(forgotPasswordRequestSchema),
    defaultValues: { phoneNumber: savedRecovery?.phoneNumber ?? '' },
  });
  const verifyForm = useForm<TVerifyOtpSchema>({
    resolver: zodResolver(verifyOtpSchema),
    defaultValues: { code: '' },
  });
  const resetForm = useForm<TResetPasswordSchema>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });
  const visibleStep = editingPhone ? 'request' : recoveryStep;
  const isCurrentPhone = editingPhone && requestForm.watch('phoneNumber') === recoveryPhone;
  const resetError = visibleStep === 'reset' ? resetForm.formState.errors.root?.server?.message : undefined;
  const deliveryWarning = resendError && <p className="office-account-status" data-tone="warning" role="alert">{resendError}</p>;
  const resendLabel = recoveryStep === 'reset' ? 'إرسال رمز جديد' : 'إعادة إرسال الرمز';
  const busy = loading === 'pending' || isSendingCode || requestForm.formState.isSubmitting ||
    verifyForm.formState.isSubmitting || resetForm.formState.isSubmitting;

  const runRecoveryRequest = async (request: (signal?: AbortSignal) => Promise<void>) => {
    if (requestPending.current) return;
    requestPending.current = true;
    try {
      await request(requestScope.current?.signal);
    } finally {
      requestPending.current = false;
    }
  };

  const sendCode = (phoneNumber: string) => runRecoveryRequest(async signal => {
    setIsSendingCode(true);
    setResendError(null);
    try {
      const response = await dispatch(thunkForgotPassword({ phoneNumber }, { signal }));
      if (signal?.aborted) return;
      if (thunkForgotPassword.fulfilled.match(response)) {
        verifiedCode.current = '';
        verifyForm.reset();
        if (phoneNumber === recoveryPhone) resetForm.clearErrors('root');
        else resetForm.reset();
        const seconds = readOtpCooldown(response.payload) ?? otpResendSeconds;
        rememberPasswordRecovery(phoneNumber, response.payload, seconds);
        startCooldown(seconds);
        setEditingPhone(false);
      } else {
        const message = response.payload ?? 'تعذّر إرسال رمز الاستعادة. حاول مرة أخرى.';
        if (visibleStep !== 'request') {
          setResendError(message);
          const seconds = readOtpCooldown(message);
          if (seconds !== null) {
            rememberRecoveryResendDelay(phoneNumber, seconds);
            startCooldown(seconds);
          }
        } else {
          requestForm.setError('phoneNumber', { type: 'server', message }, { shouldFocus: true });
        }
      }
    } finally {
      setIsSendingCode(false);
    }
  });

  const verifyCode = verifyForm.handleSubmit(({ code }) => runRecoveryRequest(async signal => {
    setResendError(null);
    const response = await dispatch(thunkVerifyOtp({ phoneNumber: recoveryPhone, code }, { signal }));
    if (signal?.aborted) return;
    if (thunkVerifyOtp.fulfilled.match(response)) {
      verifiedCode.current = code;
    } else if (thunkVerifyOtp.rejected.match(response)) {
      verifyForm.setError('code', {
        type: 'server',
        message: response.payload ?? 'تعذّر التحقق من الرمز. حاول مرة أخرى.',
      }, { shouldFocus: true });
    }
  }));

  const updatePassword = resetForm.handleSubmit(({ newPassword }) => runRecoveryRequest(async signal => {
    setResendError(null);
    const response = await dispatch(thunkResetPassword({
      phoneNumber: recoveryPhone,
      otpCode: verifiedCode.current,
      newPassword,
    }, { signal }));
    if (signal?.aborted) return;
    if (thunkResetPassword.fulfilled.match(response)) {
      clearPasswordRecoverySession();
      sileo.success({ title: response.payload });
      navigate(loginUrl, { replace: true, state: { verifiedPhone: recoveryPhone } });
    } else if (thunkResetPassword.rejected.match(response)) {
      resetForm.setError('root.server', {
        type: 'server',
        message: response.payload ?? 'تعذّر حفظ كلمة المرور. حاول مرة أخرى.',
      });
    }
  }));

  const editPhone = () => {
    if (requestPending.current) return;
    requestForm.reset({ phoneNumber: recoveryPhone });
    setEditingPhone(true);
  };

  const submitPhone = requestForm.handleSubmit(({ phoneNumber }) => {
    if (editingPhone && phoneNumber === recoveryPhone) {
      setEditingPhone(false);
      return;
    }
    return sendCode(phoneNumber);
  });

  return (
    <>
      <header>
        <h1>استعادة الحساب</h1>
        <ol className="office-recovery-steps" aria-label="خطوات استعادة الحساب">
          {recoverySteps.map(([step, label], index) => (
            <li key={step} aria-current={visibleStep === step ? 'step' : undefined}>
              <b aria-hidden>{(index + 1).toLocaleString('ar-EG')}</b>{label}
            </li>
          ))}
        </ol>
      </header>

      {recoveryMessage && !editingPhone && !resendError && !resetError && <p className="office-account-status" role="status">{recoveryMessage}</p>}
      {visibleStep === 'reset' && deliveryWarning}

      {visibleStep === 'request' && (
        <form onSubmit={submitPhone} noValidate>
          <AccountField id="forgot-phone" type="tel" label="رقم الموبايل المسجل" icon={Phone}
            placeholder="أدخل رقم الموبايل" autoComplete="tel" autoFocus={editingPhone} readOnly={busy}
            error={requestForm.formState.errors.phoneNumber?.message}
            {...requestForm.register('phoneNumber', { setValueAs: normalizeDigits })} />
          <button className="cta" type="submit" disabled={busy}>
            {isSendingCode ? 'جارٍ الإرسال…' : isCurrentPhone ? 'استكمل استعادة الحساب' : 'إرسال رمز التحقق'}<ArrowLeft size={17} strokeWidth={1.65} aria-hidden/>
          </button>
        </form>
      )}

      {visibleStep === 'verify' && (
        <>
          <p className="subtitle">رمز الاستعادة لرقم <bdi>{recoveryPhone}</bdi></p>
          {deliveryWarning}
          <form onSubmit={verifyCode} noValidate>
            <Controller name="code" control={verifyForm.control} render={({ field, fieldState }) => (
              <AccountCodeField name={field.name} value={field.value} inputRef={field.ref} autoFocus readOnly={busy}
                onChange={code => { verifyForm.clearErrors('code'); field.onChange(code); }}
                onInvalidPaste={message => verifyForm.setError('code', { type: 'clipboard', message })}
                onComplete={() => { if (!busy) void verifyCode(); }} error={fieldState.error?.message} />
            )}/>
            <button className="cta" type="submit" disabled={busy}>
              {verifyForm.formState.isSubmitting ? 'جارٍ التحقق…' : 'تأكيد الرمز'}<ArrowLeft size={17} strokeWidth={1.65} aria-hidden/>
            </button>
          </form>
        </>
      )}

      {visibleStep === 'reset' && (
        <form onSubmit={updatePassword} noValidate>
          <AccountPasswordFields
            password={{ ...resetForm.register('newPassword'), id: 'new-password', label: 'كلمة المرور الجديدة',
              autoFocus: true, readOnly: busy, error: resetForm.formState.errors.newPassword?.message }}
            confirmation={{ ...resetForm.register('confirmPassword'), id: 'confirm-password', label: 'تأكيد كلمة المرور',
              readOnly: busy, error: resetForm.formState.errors.confirmPassword?.message }} />
          <button className="cta" type="submit" disabled={busy}>
            {resetForm.formState.isSubmitting ? 'جارٍ الحفظ…' : 'حفظ كلمة المرور الجديدة'}<ArrowLeft size={17} strokeWidth={1.65} aria-hidden/>
          </button>
          {resetError && !resendError && <p className="error" role="alert">{resetError}</p>}
        </form>
      )}
      {editingPhone && !isCurrentPhone && (
        <div className="office-recovery-links">
          <button type="button" disabled={busy} onClick={() => setEditingPhone(false)}>
            {recoveryStep === 'reset' ? 'العودة لتغيير كلمة المرور' : 'العودة لإدخال الرمز'}
          </button>
        </div>
      )}
      {visibleStep !== 'request' && (
        <div className="office-recovery-links">
          <button type="button" disabled={busy} onClick={editPhone}>تعديل الرقم</button>
          {(recoveryStep === 'verify' || resetError) && (
            <button type="button" disabled={busy || remaining > 0} onClick={() => void sendCode(recoveryPhone)}>
              {isSendingCode ? 'جارٍ إرسال الرمز…' : remaining > 0 ? `${resendLabel} (${remaining.toLocaleString('ar-EG')} ثانية)` : resendLabel}
            </button>
          )}
        </div>
      )}
      <p className="office-recovery-links"><Link to={loginUrl} onClick={clearPasswordRecoverySession}>العودة لتسجيل الدخول</Link></p>
    </>
  );
}
