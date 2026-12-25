import usePageTitle from '../../hooks/usePageTitle';
import { planSelection } from './planSelection';
import AccountField from './AccountField';
import { ArrowLeft, Phone } from 'lucide-react';
import { normalizeDigits } from '@mohamy/shared-utils';
import { otpResendSeconds, readOtpCooldown, rememberPhoneVerificationCooldown } from './useOtpCooldown';
import { useRef, useState } from "react";
import { useAuthRequestScope } from './useAuthRequestScope';
import { Link, useLocation, useNavigate } from"react-router-dom";

import { useForm, type SubmitHandler } from"react-hook-form";
import { loginSchema, type loginSchemaType } from"../../validations/loginSchema";
import { zodResolver } from"@hookform/resolvers/zod";
import { useAppDispatch } from"../../hooks/reduxHooks";
import thunkAuthLogin from"../../redux/auth/thunk/thunkAuthLogin";
import thunkRequestPhoneVerification from"../../redux/auth/thunk/thunkRequestPhoneVerification";
import { sileo } from"sileo";

const Login = () => {
  usePageTitle('تسجيل الدخول');
 const dispatch = useAppDispatch();
 const navigate = useNavigate();
 const location = useLocation();
 const phoneToEdit = typeof location.state?.phoneToEdit === 'string' ? location.state.phoneToEdit : undefined;
 const verifiedPhone = typeof location.state?.verifiedPhone === 'string' ? location.state.verifiedPhone : undefined;
 const [savedPhone] = useState(() => { try { return localStorage.getItem('office.login.phone') || ''; } catch { return ''; } });
 const [remember, setRemember] = useState(Boolean(savedPhone) && (!verifiedPhone || savedPhone === verifiedPhone));
 const [formError, setFormError] = useState<string | null>(null);
 const requestScope = useAuthRequestScope();
 const requestPending = useRef(false);

 const { register, handleSubmit, setFocus, formState: { errors, isSubmitting } } = useForm<loginSchemaType>({
 defaultValues:{ phone:phoneToEdit ?? verifiedPhone ?? savedPhone, password:'' },
 mode:'onChange',
 resolver: zodResolver(loginSchema),
 });

 const plan = planSelection(location.search);
 const redirectTo = (location.state as { from?: string } | null)?.from || (plan ? '/subscription?' + plan : '/');

 const requestVerification = async (phone: string, signal?: AbortSignal) => {
   const response = await dispatch(thunkRequestPhoneVerification({ phoneNumber: phone }, { signal }));
   if (signal?.aborted) return;
   const accepted = thunkRequestPhoneVerification.fulfilled.match(response);
   const delivery = accepted ? response.payload : {
     codeSent: false, message: response.payload ?? 'تعذّر إرسال رمز التحقق. حاول مرة أخرى.',
   };
   const cooldown = readOtpCooldown(delivery.message);
   if (!accepted && cooldown === null) {
     setFormError(delivery.message);
     setFocus('phone');
     return;
   }
   const seconds = cooldown ?? otpResendSeconds;
   rememberPhoneVerificationCooldown(phone, seconds, delivery);
   navigate(`/auth/verify-phone?phone=${encodeURIComponent(phone)}${plan ? '&' + plan : ''}`, {
     state: { cooldown: seconds, delivery, from: redirectTo },
   });
 };

 const onSubmit: SubmitHandler<loginSchemaType> = async (data) => {
   const signal = requestScope.current?.signal;
   if (requestPending.current || signal?.aborted) return;
   requestPending.current = true;
   setFormError(null);
   try {
     const response = await dispatch(thunkAuthLogin(data, { signal }));
     if (thunkAuthLogin.fulfilled.match(response)) {
       try {
         if (remember) localStorage.setItem('office.login.phone', data.phone);
         else localStorage.removeItem('office.login.phone');
       } catch { /* Storage is optional. */ }
       sileo.success({ title: 'تم تسجيل الدخول بنجاح' });
       return;
     }
     if (signal?.aborted) return;
     const message = typeof response.payload === 'string' ? response.payload : 'تعذّر تسجيل الدخول. حاول مرة أخرى.';
     if (message.includes('يجب تأكيد رقم الهاتف')) {
       await requestVerification(data.phone, signal);
     } else {
       setFormError(message);
       setFocus('phone');
     }
   } finally {
     requestPending.current = false;
   }
 };

 return <><h1>تسجيل الدخول</h1><form onSubmit={handleSubmit(onSubmit)} noValidate>
   {formError && <p className="error" role="alert">{formError}</p>}
   <AccountField id="login-phone" label="رقم الموبايل" icon={Phone} type="tel" placeholder="01xxxxxxxxx" autoComplete="username" autoFocus={Boolean(phoneToEdit)} {...register('phone', { setValueAs: normalizeDigits, onChange: () => setFormError(null) })} error={errors.phone?.message}/>
   <AccountField id="login-password" label="كلمة المرور" type="password" placeholder="أدخل كلمة المرور" autoComplete="current-password" autoFocus={Boolean(verifiedPhone && !phoneToEdit)} {...register('password', {onChange:()=>setFormError(null)})} error={errors.password?.message}/>
   <div className="options"><label className="remember" title="حفظ رقم الموبايل على هذا الجهاز"><input type="checkbox" className="tick" checked={remember} onChange={e => {setRemember(e.target.checked); if (!e.target.checked) { try { localStorage.removeItem('office.login.phone'); } catch { /* Optional storage. */ } }}}/>احفظ رقم الموبايل</label><Link to={'/auth/forgot-password' + (plan ? '?' + plan : '')}>نسيت كلمة المرور؟</Link></div>
   <button className="cta" type="submit" disabled={isSubmitting}>{isSubmitting ? 'جارٍ التحقق…' : 'دخول إلى المكتب'}<ArrowLeft size={19} strokeWidth={1.65} aria-hidden/></button>
 </form><p className="switch">{'أول مرة تستخدم محامي سمارت؟\u3000'}<Link to={'/auth/sign-up' + (plan ? '?' + plan : '')}>إنشاء حساب</Link></p></>;
};
export default Login;
