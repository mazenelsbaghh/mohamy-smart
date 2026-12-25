import FactDictation from './FactDictation';
import { addNewFactSchema, type addNewFactSchemaType } from'../../validations/addNewFactSchema';
import { useForm, type SubmitHandler } from'react-hook-form';
import { zodResolver } from'@hookform/resolvers/zod';
import { OfficeButton } from '../office/OfficeUI';

type TAddNewFact = {
 onAdd: (fact: string) => Promise<void>;
 onClose: () => void;
 isSaving: boolean;
 saveError: string | null;
}
const AddNewFact = ({ onAdd, onClose, isSaving, saveError }: TAddNewFact) => {
 const { register, handleSubmit, getValues, setValue, formState: { errors, isValid } } = useForm<addNewFactSchemaType>({
 mode:'onChange',
 resolver: zodResolver(addNewFactSchema),
 });

 const onSubmit: SubmitHandler<addNewFactSchemaType> = ({ fact }) => onAdd(fact);
 return (
 <form dir="rtl" className="office-save-facts office-reference-fields" onSubmit={handleSubmit(onSubmit)}>
   <label className="office-field">نص الواقعة
     <textarea rows={5} autoFocus required disabled={isSaving} aria-invalid={Boolean(errors.fact)}
       aria-describedby={errors.fact || saveError ? 'new-fact-error' : undefined} {...register('fact')}/>
   </label>
   <FactDictation disabled={isSaving} append={text => setValue('fact',[getValues('fact'),text].filter(Boolean).join(' '),{shouldValidate:true,shouldDirty:true})}/>
   {(errors.fact || saveError) && <p id="new-fact-error" role="alert" className="text-[var(--danger-text)]">{errors.fact?.message ?? saveError}</p>}
   <div className="office-save-actions">
     <OfficeButton type="submit" disabled={!isValid || isSaving}>{isSaving ? 'جارٍ حفظ الواقعة…' : 'إضافة الواقعة'}</OfficeButton>
     <OfficeButton secondary onClick={onClose} disabled={isSaving}>إلغاء</OfficeButton>
   </div>
 </form>
 )
}

export default AddNewFact
