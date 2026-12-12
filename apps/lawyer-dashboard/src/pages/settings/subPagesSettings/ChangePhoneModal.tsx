import { normalizeDigits } from '@mohamy/shared-utils';
import { useRef, useState, type FormEvent } from 'react';
import { sileo } from 'sileo';
import { OfficeButton } from '../../../components/office/OfficeUI';
import FormModal from '../../../components/ui/form/FormModal';
import { useAppDispatch, useAppSelector } from '../../../hooks/reduxHooks';
import thunkChangePhoneRequest from '../../../redux/settings/thunk/thunkChangePhoneRequest';
import thunkChangePhoneVerify from '../../../redux/settings/thunk/thunkChangePhoneVerify';
import AccountCodeField from '../../auth/AccountCodeField';

interface ChangePhoneModalProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

const ChangePhoneModal = ({ isOpen, onOpenChange }: ChangePhoneModalProps) => {
  const dispatch = useAppDispatch();
  const loading = useAppSelector(state => state.settings.changePhoneLoading === 'pending');
  const pending = useRef(false);
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPhoneNumber, setNewPhoneNumber] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [error, setError] = useState('');

  const verifying = step === 'verify';
  const canSubmit = verifying ? otpCode.length === 6 : Boolean(currentPassword && newPhoneNumber.trim());

  const close = () => {
    onOpenChange(false);
    setStep('request');
    setCurrentPassword('');
    setNewPhoneNumber('');
    setOtpCode('');
    setError('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || pending.current || loading) return;
    pending.current = true;
    setError('');
    try {
      if (verifying) {
        await dispatch(thunkChangePhoneVerify({ otpCode })).unwrap();
        sileo.success({ title: 'تم تغيير رقم الهاتف بنجاح' });
        close();
        window.location.reload();
      } else {
        await dispatch(thunkChangePhoneRequest({ currentPassword, newPhoneNumber: newPhoneNumber.trim() })).unwrap();
        setCurrentPassword('');
        setStep('verify');
      }
    } catch (failure) {
      if (failure === 'OTP is invalid or expired.') setError('رمز التحقق غير صحيح أو انتهت صلاحيته.');
      else if (typeof failure === 'string' && failure.trim()) setError(failure);
      else setError(verifying ? 'تعذّر التحقق من الرمز. جرّب مرة تانية.' : 'تعذّر إرسال رمز التحقق. جرّب مرة تانية.');
    } finally {
      pending.current = false;
    }
  };

  const actionLabel = verifying ? 'تحقق وحفظ' : 'إرسال رمز التحقق';
  const pendingLabel = verifying ? 'جارٍ التحقق من الرمز…' : 'جارٍ إرسال الرمز…';

  return (
    <FormModal isOpen={isOpen} onClose={close} isDismissable={!loading} appearance="office"
      title={verifying ? 'التحقق من رقم الهاتف' : 'تغيير رقم الهاتف'}>
      <form dir="rtl" className="office-save-facts office-reference-fields" aria-busy={loading} onSubmit={submit}>
        {verifying ? (
          <>
            <p className="mb-4 text-center text-[var(--office-muted)]">أرسلنا الرمز إلى <bdi>{newPhoneNumber.trim()}</bdi></p>
            <AccountCodeField name="otpCode" value={otpCode} autoFocus readOnly={loading} error={error} onInvalidPaste={setError}
              onChange={code => {
                setOtpCode(code);
                setError('');
              }} />
          </>
        ) : (
          <>
            <label className="office-field">كلمة المرور الحالية
              <input type="password" autoComplete="current-password" value={currentPassword} dir="ltr" autoFocus required
                disabled={loading} onChange={event => {
                  setCurrentPassword(event.currentTarget.value);
                  setError('');
                }} />
            </label>
            <label className="office-field">رقم الهاتف الجديد
              <input type="tel" autoComplete="tel" value={newPhoneNumber} dir="ltr" required disabled={loading}
                onChange={event => {
                  setNewPhoneNumber(normalizeDigits(event.currentTarget.value));
                  setError('');
                }} />
            </label>
            {error && <p role="alert" className="mt-2 text-[var(--danger-text)]">{error}</p>}
          </>
        )}
        <div className="office-save-actions">
          <OfficeButton type="submit" disabled={loading || !canSubmit}>{loading ? pendingLabel : actionLabel}</OfficeButton>
          <OfficeButton secondary onClick={close} disabled={loading}>إلغاء</OfficeButton>
        </div>
      </form>
    </FormModal>
  );
};

export default ChangePhoneModal;
