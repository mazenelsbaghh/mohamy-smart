import { passwordSchema } from '@mohamy/shared-validations';
import { useState, type ComponentProps } from 'react';
import AccountField from './AccountField';

type PasswordFieldProps = Omit<ComponentProps<typeof AccountField>,
  'type' | 'placeholder' | 'autoComplete' | 'aria-describedby'> & { id: string };

type AccountPasswordFieldsProps = {
  password: PasswordFieldProps;
  confirmation: PasswordFieldProps;
};

export default function AccountPasswordFields({ password, confirmation }: AccountPasswordFieldsProps) {
  const [hint, setHint] = useState('');
  const hintId = `${password.id}-hint`;

  return <>
    <div className="grid">
      <AccountField {...password} type="password" placeholder="أدخل كلمة المرور"
        autoComplete="new-password" aria-describedby={hintId} onChange={event => {
          password.onChange?.(event);
          const input = event.currentTarget.value;
          const check = passwordSchema.safeParse(input);
          setHint(!input ? '' : check.success ? 'كلمة المرور تستوفي الشروط' : check.error.issues[0].message);
        }} />
      <AccountField {...confirmation} type="password" placeholder="اكتبها مرة أخرى"
        autoComplete="new-password" />
    </div>
    <p className="hint" id={hintId} aria-live="polite">{hint && !password.error ? hint : 'من ٨ إلى ٣٠ حرفًا، منها حرف إنجليزي كبير وآخر صغير ورقم ورمز مثل @.'}</p>
  </>;
}
