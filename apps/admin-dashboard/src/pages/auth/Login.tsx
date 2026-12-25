import { ArrowLeft, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { useForm, type SubmitHandler } from "react-hook-form";
import { loginSchema, type loginSchemaType } from "../../validations/loginSchema";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAppDispatch } from "../../redux/hooks";
import thunkAuthLogin from "../../redux/auth/thunk/thunkAuthLogin";
import { sileo } from "sileo";

const Login = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const { register, handleSubmit, setFocus, formState: { errors } } = useForm<loginSchemaType>({
    mode: 'onChange',
    resolver: zodResolver(loginSchema),
  });

  const onSubmit: SubmitHandler<loginSchemaType> = async (data) => {
    setIsSubmitting(true);
    setFormError(null);
    const result = await dispatch(thunkAuthLogin({ ...data, twoFactorCode: code?.trim() }));
    setIsSubmitting(false);
    if (thunkAuthLogin.fulfilled.match(result)) {
      sileo.success({ title: "تم تسجيل الدخول بنجاح" });
      navigate('/', { replace: true });
      return;
    }
    const errorMessage = String(result.payload ?? 'تعذّر تسجيل الدخول. حاول مرة أخرى.');
    setFormError(errorMessage);
    if (result.payload !== undefined && result.meta.twoFactor) {
      setCode('');
      return;
    }
    sileo.error({ title: errorMessage });
    setFocus("email");
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <h1>تسجيل الدخول</h1>
      <p className="subtitle">لوحة إدارة المنصة</p>
      {formError && <p role="alert" className="mb-3 text-red-800">{formError}</p>}
      <div className="field">
        <label className="field-label" htmlFor="login-email">البريد الإلكتروني</label>
        <div className="input">
          <Mail size={18} aria-hidden />
          <input id="login-email" type="email" dir="ltr" autoComplete="username" placeholder="name@example.com"
            aria-invalid={!!errors.email} aria-describedby={errors.email ? 'email-error' : undefined}
            {...register('email', { onChange: () => formError && setFormError(null) })} />
        </div>
        {errors.email && <p id="email-error" role="alert" className="text-red-800">{errors.email.message}</p>}
      </div>
      <div className="field">
        <label className="field-label" htmlFor="login-password">كلمة المرور</label>
        <div className="input">
          <LockKeyhole size={18} aria-hidden />
          <input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
            placeholder="أدخل كلمة المرور" aria-invalid={!!errors.password} aria-describedby={errors.password ? 'password-error' : undefined}
            {...register('password', { onChange: () => formError && setFormError(null) })} />
          <button type="button" className="show" aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            onClick={() => setShowPassword(!showPassword)}>
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {errors.password && <p id="password-error" role="alert" className="text-red-800">{errors.password.message}</p>}
      </div>
      {code !== null && <div className="field">
        <label className="field-label" htmlFor="login-code">رمز التحقق</label>
        <div className="input">
          <ShieldCheck size={18} aria-hidden />
          <input id="login-code" dir="ltr" autoComplete="one-time-code" autoFocus required maxLength={20}
            placeholder="من تطبيق المصادقة أو رمز استرداد" value={code} onChange={event => setCode(event.target.value)} />
        </div>
      </div>}
      <button type="submit" className="cta mb-5" disabled={isSubmitting} aria-busy={isSubmitting}>
        تسجيل الدخول <ArrowLeft size={18} aria-hidden />
      </button>
    </form>
  );
};

export default Login;
