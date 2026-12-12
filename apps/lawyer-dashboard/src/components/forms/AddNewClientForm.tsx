import { CustomInput } from'@mohamy/shared-ui';
import { Textarea } from"@heroui/react";
import { useForm, type SubmitHandler } from"react-hook-form";
import { addNewClientSchema, type addNewClientType } from"../../validations/addNewClientSchema";
import { zodResolver } from"@hookform/resolvers/zod";
import { useAppDispatch, useAppSelector } from"../../hooks/reduxHooks";
import thunkAddNewClient from"../../redux/clients/thunk/thunkAddNewClient";
import { sileo } from"sileo";
import { useState } from 'react';
import type { TClient } from '../../types/types';
import FormSection from"../ui/form/FormSection";
import FormModal from '../ui/form/FormModal';
import { OfficeButton } from '../office/OfficeUI';

type TPropsDate = {
 onClose: () => void;
 onCreated: (client?: TClient) => void;
};

const AddNewClientForm = ({ onClose, onCreated }: TPropsDate) => {
 const dispatch = useAppDispatch();
 const { user } = useAppSelector((state) => state.auth);
 const [saveFailed, setSaveFailed] = useState(false);
 const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<addNewClientType>({
 mode:"onChange",
 resolver: zodResolver(addNewClientSchema),
 });

 const onSubmit: SubmitHandler<addNewClientType> = async (data) => {
 if (!user) return;
 setSaveFailed(false);
 try {
 const client = await dispatch(thunkAddNewClient({
 clientName: data.fullName,
 phoneNumber: data.phone,
 email: data.email,
 notes: data.notes,
 address: data.address,
 nationalId: data.nationalId,
 governorate: data.governorate,
 })).unwrap();
 if (!client?.id) sileo.success({ title:'تم حفظ بيانات الموكل' });
 onCreated(client);
 onClose();
 } catch {
 setSaveFailed(true);
 }
 };

 return (
 <FormModal isOpen onClose={onClose} appearance="office" title="إضافة موكل جديد" size="3xl" isDismissable={!isSubmitting}>
 <form
 className="office-reference-fields px-6 pb-6 pt-5 flex flex-col gap-5"
 onSubmit={handleSubmit(onSubmit)}
 dir="rtl"
 >
 <FormSection label="البيانات الشخصية">
 <CustomInput
 type="text"
 label="الاسم الكامل"
 isInvalid={!!errors.fullName}
 errorMessage={errors.fullName?.message}
 {...register("fullName")}
 />
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <CustomInput
 type="tel"
 dir="ltr"
 label="رقم الهاتف"
 isInvalid={!!errors.phone}
 errorMessage={errors.phone?.message}
 {...register("phone")}
 />
 <CustomInput
 type="email"
 dir="ltr"
 label="البريد الإلكتروني"
 isInvalid={!!errors.email}
 errorMessage={errors.email?.message}
 {...register("email")}
 />
 </div>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <CustomInput
 type="text"
 inputMode="numeric"
 dir="ltr"
 label="الرقم القومي"
 isInvalid={!!errors.nationalId}
 errorMessage={errors.nationalId?.message}
 {...register("nationalId")}
 />
 <CustomInput
 type="text"
 label="المحافظة"
 isInvalid={!!errors.governorate}
 errorMessage={errors.governorate?.message}
 {...register("governorate")}
 />
 </div>
 </FormSection>

 <FormSection label="معلومات إضافية" optional withTopDivider>
 <CustomInput
 type="text"
 label="العنوان"
 isInvalid={!!errors.address}
 errorMessage={errors.address?.message}
 {...register("address")}
 />
 <Textarea
 label="ملاحظات"
 isInvalid={!!errors.notes}
 errorMessage={errors.notes?.message}
 {...register("notes")}
 />
 </FormSection>

 {saveFailed && <p role="alert" className="text-[var(--danger-text)]">تعذّر إضافة الموكل. البيانات لسه موجودة. جرّب الحفظ تاني.</p>}
 <div className="office-save-actions">
   <OfficeButton type="submit" disabled={isSubmitting}>{isSubmitting ? 'جارٍ الحفظ…' : 'إضافة الموكل'}</OfficeButton>
   <OfficeButton secondary disabled={isSubmitting} onClick={onClose}>إلغاء</OfficeButton>
 </div>
 </form>
 </FormModal>
 );
};

export default AddNewClientForm;
