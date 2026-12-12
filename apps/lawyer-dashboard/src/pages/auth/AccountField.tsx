import { useState, type ComponentProps, type MouseEvent } from 'react';
import { Eye, EyeOff, LockKeyhole, type LucideIcon } from 'lucide-react';

type Props = ComponentProps<'input'> & { label: string; icon?: LucideIcon | null; error?: string };

function focusInputFromWrapper(event: MouseEvent<HTMLSpanElement>) {
  if (event.target instanceof Element && event.target.closest('input, button')) return;
  event.currentTarget.querySelector('input')?.focus();
}

export default function AccountField({ label, icon: Icon = LockKeyhole, error, id, type = 'text',
  dir, 'aria-describedby': description, ...input }: Props) {
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';
  const direction = dir ?? (isPassword || type === 'tel' || type === 'email' ? 'ltr' : undefined);
  const describedBy = [description, error && id + '-error'].filter(Boolean).join(' ');
  return <div className="field">
    <label htmlFor={id} className="field-label">{label}</label>
    <span className="input" onClick={focusInputFromWrapper}>{Icon && <Icon size={18} strokeWidth={1.65} aria-hidden="true" />}
      <input {...input} id={id} type={isPassword && visible ? 'text' : type} aria-invalid={Boolean(error)}
        aria-describedby={describedBy || undefined} dir={direction} data-account-password={isPassword || undefined} />
      {isPassword && <button type="button" className="show" aria-label={(visible ? 'إخفاء ' : 'إظهار ') + label}
        aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={19} strokeWidth={1.65} aria-hidden/> : <Eye size={19} strokeWidth={1.65} aria-hidden/>}
      </button>}
    </span>
    {error && <small role="alert" id={id + '-error'} className="error">{error}</small>}
  </div>;
}
