import { useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { sileo } from 'sileo';
import { OfficeButton } from '../../../components/office/OfficeUI';
import { useAppDispatch, useAppSelector } from '../../../hooks/reduxHooks';
import { profileSchema, type TProfileSchema } from '../../../validations/profileSchema';
import thunkUpdateProfile from '../../../redux/settings/thunk/thunkUpdateProfile';
import type { TProfile } from '../../../types/types';
import ChangePhoneModal from './ChangePhoneModal';

type ProfileSection = 'office' | 'contact';

const ProfileComponent = ({ profile }: { profile: TProfile }) => {
  const dispatch = useAppDispatch();
  const saving = useAppSelector(state => state.settings.updateLoading === 'pending');
  const [editing, setEditing] = useState<ProfileSection | null>(null);
  const [isChangePhoneOpen, setIsChangePhoneOpen] = useState(false);
  const { register, reset, trigger, getValues, formState: { errors } } = useForm<TProfileSchema>({
    resolver: zodResolver(profileSchema),
  });

  function openEdit(section: ProfileSection) {
    reset({ fullName: profile.fullName, officeName: profile.officeName ?? '', email: profile.email, phoneNumber: profile.phoneNumber });
    setEditing(section);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || saving) return;
    const fields: (keyof TProfileSchema)[] = editing === 'office' ? ['fullName', 'officeName'] : ['email'];
    if (!await trigger(fields, { shouldFocus: true })) return;
    const { fullName, officeName, email } = getValues();
    try {
      await dispatch(thunkUpdateProfile(editing === 'office' ? { fullName, officeName } : { email })).unwrap();
      setEditing(null);
      sileo.success({ title: 'تم تحديث الملف الشخصي بنجاح' });
    } catch (error) {
      sileo.error({ title: typeof error === 'string' ? error : 'تعذّر حفظ التعديلات' });
    }
  }

  const saveActions = (
    <div className="settings-edit-actions">
      <OfficeButton type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ التعديلات'}</OfficeButton>
      <OfficeButton secondary disabled={saving} onClick={() => setEditing(null)}>إلغاء</OfficeButton>
    </div>
  );

  return (
    <div className="settings-profile office-reference-fields">
      <section className="settings-profile-section">
        <h2>بيانات المكتب</h2>
        {editing === 'office' ? (
          <form onSubmit={save} noValidate>
            <div className="settings-profile-grid">
              <label className="office-field">اسم المحامي
                <input autoFocus autoComplete="name" aria-invalid={!!errors.fullName} {...register('fullName')}/>
                {errors.fullName && <small role="alert">{errors.fullName.message}</small>}
              </label>
              <label className="office-field">اسم المكتب
                <input autoComplete="organization" aria-invalid={!!errors.officeName} {...register('officeName')}/>
                {errors.officeName && <small role="alert">{errors.officeName.message}</small>}
              </label>
            </div>
            {saveActions}
          </form>
        ) : (
          <>
            <div className="settings-profile-identity">
            <span aria-hidden>{profile.fullName?.trim().split(/\s+/).slice(0,2).map(part => part[0]).join(' ')}</span>
            <dl className="settings-profile-grid">
              <div><dt>اسم المحامي</dt><dd>{profile.fullName}</dd></div>
              <div><dt>اسم المكتب</dt><dd>{profile.officeName || '—'}</dd></div>
            </dl>
            </div>
            <OfficeButton secondary disabled={saving} onClick={() => openEdit('office')}>تعديل بيانات المكتب</OfficeButton>
          </>
        )}
      </section>

      <section className="settings-profile-section">
        <h2>وسائل التواصل</h2>
        {editing === 'contact' ? (
          <form onSubmit={save} noValidate>
            <label className="office-field">البريد الإلكتروني
              <input autoFocus type="email" autoComplete="email" dir="ltr" aria-invalid={!!errors.email} {...register('email')}/>
              {errors.email && <small role="alert">{errors.email.message}</small>}
            </label>
            <div className="settings-contact-row">
              <div><b>رقم الهاتف</b><small><bdi>{profile.phoneNumber || '—'}</bdi></small></div>
              <OfficeButton secondary disabled={saving} onClick={() => setIsChangePhoneOpen(true)}>تعديل رقم الهاتف</OfficeButton>
            </div>
            {saveActions}
          </form>
        ) : (
          <>
          <div className="settings-contact-row">
            <div><b>رقم الموبايل</b><small><bdi>{profile.phoneNumber || '—'}</bdi></small></div>
            <OfficeButton secondary disabled={saving} onClick={() => setIsChangePhoneOpen(true)}>تعديل الرقم</OfficeButton>
          </div>
          <div className="settings-contact-row">
            <div><b>البريد الإلكتروني</b><small><bdi>{profile.email}</bdi></small></div>
            <OfficeButton secondary disabled={saving} aria-label="تعديل وسائل التواصل" onClick={() => openEdit('contact')}>تعديل البريد</OfficeButton>
          </div>
          </>
        )}
      </section>
      <ChangePhoneModal isOpen={isChangePhoneOpen} onOpenChange={setIsChangePhoneOpen}/>
    </div>
  );
};

export default ProfileComponent;
