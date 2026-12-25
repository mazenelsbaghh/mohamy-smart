import usePageTitle from '../../hooks/usePageTitle';
import { planSelection } from './planSelection';
import { otpResendSeconds, readOtpCooldown, rememberPhoneVerificationCooldown } from './useOtpCooldown';
import AccountField from './AccountField';
import AccountPasswordFields from './AccountPasswordFields';
import { Phone, Mail, MapPin, UserRound, ArrowLeft } from 'lucide-react';
import { EGYPT_GOVERNORATES, normalizeDigits } from '@mohamy/shared-utils';
import { useEffect, useRef, useState } from "react";
import { useAuthRequestScope } from './useAuthRequestScope';
import { Link, useNavigate, useLocation } from"react-router-dom";


import { useForm, type SubmitHandler } from"react-hook-form";
import { signupSchema, type signupSchemaType } from"../../validations/signupSchema";
import { zodResolver } from"@hookform/resolvers/zod";
import { useAppDispatch } from"../../hooks/reduxHooks";
import thunkAuthRegister from"../../redux/auth/thunk/thunkAuthRegister";

export type SignUpDetails = Pick<signupSchemaType, 'fullName' | 'phoneNumber' | 'email' | 'governorate' | 'agreeToTerms'>;

function registrationConflictField(message: string) {
  // Registration conflicts currently identify the field in their message.
  if (message.startsWith('رقم الهاتف مسجّل بالفعل.')) return 'phoneNumber';
  if (message.startsWith('البريد الإلكتروني مستخدم بالفعل.')) return 'email';
}

const SignUp = () => {
  usePageTitle('إنشاء حساب جديد');
 const location = useLocation();
 const plan = planSelection(location.search);
 const detailsToCorrect = (location.state as { signUpDetails?: SignUpDetails } | null)?.signUpDetails;
 const dispatch = useAppDispatch();
 const navigate = useNavigate();
 const [formError, setFormError] = useState<string | null>(null);
 const formErrorRef = useRef<HTMLParagraphElement>(null);
 const requestScope = useAuthRequestScope();
 const requestPending = useRef(false);

 const { register, handleSubmit, getValues, setError, formState: { errors, isSubmitting } } = useForm<signupSchemaType>({
 mode:'onChange',
 resolver: zodResolver(signupSchema),
 defaultValues: {
 fullName:detailsToCorrect?.fullName ?? '',
 phoneNumber:detailsToCorrect?.phoneNumber ?? '',
 email:detailsToCorrect?.email ?? '',
 password:'',
 passwordConfirmation:'',
 governorate:detailsToCorrect?.governorate ?? '',
 agreeToTerms:detailsToCorrect?.agreeToTerms ?? false,
 },
 });

 useEffect(() => {
   if (formError) formErrorRef.current?.focus();
 }, [formError]);
 const onSubmit: SubmitHandler<signupSchemaType> = async (data) => {
   const signal = requestScope.current?.signal;
   if (requestPending.current || signal?.aborted) return;
   requestPending.current = true;
   setFormError(null);
   try {
     const response = await dispatch(thunkAuthRegister(data, { signal }));
     if (signal?.aborted) return;
     if (thunkAuthRegister.fulfilled.match(response)) {
       const { phoneNumber, ...delivery } = response.payload;
       const cooldown = readOtpCooldown(delivery.message) ?? otpResendSeconds;
       const { fullName, email, governorate, agreeToTerms } = data;
       rememberPhoneVerificationCooldown(phoneNumber, cooldown, delivery);
       navigate(`/auth/verify-phone?phone=${encodeURIComponent(phoneNumber)}${plan ? '&' + plan : ''}`, {
         replace: true,
         state: { cooldown, delivery, signUpDetails: { fullName, phoneNumber, email, governorate, agreeToTerms } satisfies SignUpDetails },
       });
     } else {
       const message = typeof response.payload === 'string' ? response.payload : 'تعذّر إنشاء الحساب. حاول مرة أخرى.';
       const field = registrationConflictField(message);
       if (!field) setFormError(message);
       else if (getValues(field) === data[field]) setError(field, { type: 'server', message }, { shouldFocus: true });
     }
   } finally {
     requestPending.current = false;
   }
 };

 return <><h1>إنشاء حساب جديد</h1><p className="subtitle">
   {detailsToCorrect ? 'صحّح رقم الموبايل واكتب كلمة المرور مرة تانية.' : 'بعد إنشاء الحساب هنرسل لك رمز لتأكيد رقم الموبايل.'}
 </p>
   <form onSubmit={handleSubmit(onSubmit)} noValidate>
     {formError && <p ref={formErrorRef} className="error" role="alert" tabIndex={-1}>{formError}</p>}
     <AccountField id="signup-fullname" label="الاسم الكامل" icon={UserRound} placeholder="الاسم كما تريد ظهوره" autoComplete="name" {...register('fullName')} error={errors.fullName?.message}/>
     <div className="grid">
       <AccountField id="signup-phone" label="رقم الموبايل" icon={Phone} type="tel" placeholder="01xxxxxxxxx" autoComplete="tel" autoFocus={Boolean(detailsToCorrect)}
         {...register('phoneNumber', { setValueAs: normalizeDigits })} error={errors.phoneNumber?.message}/>
       <div className="field">
         <label className="field-label" htmlFor="signup-governorate">المحافظة</label>
         <label className="input" htmlFor="signup-governorate">
           <MapPin size={18} strokeWidth={1.65} aria-hidden/>
           <select id="signup-governorate" {...register('governorate')}>
             <option value="">اختر المحافظة</option>
             {EGYPT_GOVERNORATES.map(gov => <option key={gov}>{gov}</option>)}
           </select>
         </label>
       </div>
     </div>
     <AccountField id="signup-email" label="البريد الإلكتروني" icon={Mail} type="email" placeholder="name@example.com" autoComplete="email" {...register('email')} error={errors.email?.message}/>
     <AccountPasswordFields
       password={{ ...register('password'), id: 'signup-password', label: 'كلمة المرور', error: errors.password?.message }}
       confirmation={{ ...register('passwordConfirmation'), id: 'signup-password-confirm',
         label: 'تأكيد كلمة المرور', error: errors.passwordConfirmation?.message }} />
     <div className="policy"><label className="remember"><input className="tick" type="checkbox"
       aria-invalid={errors.agreeToTerms ? true : undefined} aria-describedby={errors.agreeToTerms ? 'signup-policy-error' : undefined}
       {...register('agreeToTerms')}/><span>أوافق على <Link to="/terms-conditions" target="_blank">الشروط والأحكام</Link> و<Link to="/privacy-policy" target="_blank">سياسة الخصوصية</Link></span></label></div>
     {errors.agreeToTerms && <p id="signup-policy-error" role="alert" className="error">{errors.agreeToTerms.message}</p>}
     <button type="submit" className="cta" disabled={isSubmitting}>{isSubmitting ? 'جارٍ إنشاء الحساب…' : 'إنشاء الحساب'}<ArrowLeft size={19} strokeWidth={1.65} aria-hidden/></button>
   </form>
   <p className="switch">{'عندك حساب؟\u3000'}<Link to={'/auth/login' + (plan ? '?' + plan : '')}>تسجيل الدخول</Link></p>
 </>;
};
export default SignUp;
