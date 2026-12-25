import { PointEstimate, benefits } from '@mohamy/shared-ui/pricing';
import { LoadingState } from '@mohamy/shared-ui';
import OfficePolicy from './OfficePolicy';
import { Container } from'@mohamy/shared-ui';
import { useEffect, useState } from"react";
import { useAppDispatch, useAppSelector } from"../../redux/hooks";
import SubscriptionPlanCard from"../../components/pagesComponents/plansAndReview/SubscriptionPlanCard";
import HeadTitle from"../../components/public/headTitle/HeadTitle";
import { OfficeButton, OfficeHeading } from '@mohamy/shared-ui/office';
import { Plus } from 'lucide-react';

import { Input, Modal, ModalBody, ModalContent, ModalHeader, ModalFooter, Button, Checkbox, Textarea } from"@heroui/react";
import { useDisclosure } from"@heroui/react";
import fetchPlans from"../../redux/plans/thunk/fetchPlans";
import updatePlan from"../../redux/plans/thunk/updatePlan";
import createPlan from"../../redux/plans/thunk/createPlan";
import archivePlan from"../../redux/plans/thunk/archivePlan";
import restorePlan from"../../redux/plans/thunk/restorePlan";
import type { TSubscription } from"../../redux/plans/thunk/fetchPlans";
import ConfirmDialog from"../../components/ui/modal/ConfirmDialog";
import AdminFilterToolbar from"../../components/adminFilters/AdminFilterToolbar";
import { recordMatchesAdminSearch } from"../../components/adminFilters/adminFilterUtils";

import { showErrorToast } from '../../utils/toastHelpers';

function validTerms(plan: { product: string; price: number; durationDays: number; yearlyPrice: number | null; yearlyDurationDays: number }) {
  if (plan.product === 'Office' && plan.price <= 0) {
    showErrorToast('حدّد سعر اشتراك المكتب بالجنيه.');
    return false;
  }
  if (Number.isInteger(plan.durationDays) && plan.durationDays > 0 && plan.price >= 0 &&
      Number.isInteger(plan.yearlyDurationDays) && plan.yearlyDurationDays > 0 &&
      (plan.yearlyPrice === null || plan.yearlyPrice > 0)) return true;
  showErrorToast('أدخل المدة بأيام كاملة أكبر من صفر، وسعرًا غير سالب. اترك السعر السنوي فارغًا لتعطيله أو أدخل قيمة موجبة.');
  return false;
}

type Terms = { price: number; durationDays: number; yearlyPrice: number | null; yearlyDurationDays: number };

function PlanTerms({ value, onChange }: { value: Terms; onChange: (changes: Partial<Terms>) => void }) {
  const fields = { type: 'number', variant: 'bordered', labelPlacement: 'outside', placeholder: ' ' } as const;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Input {...fields} label="السعر الأساسي بالجنيه" min={0} step="0.01" value={String(value.price)}
        onValueChange={price => onChange({ price: Number(price) })} />
      <Input {...fields} label="مدة الاشتراك (بالأيام)" min={1} value={String(value.durationDays)}
        onValueChange={days => onChange({ durationDays: Number(days) })} />
      <Input {...fields} label="السعر السنوي بالجنيه" placeholder="اختياري" min={0.01} step="0.01"
        description="اتركه فارغًا لتعطيل الاشتراك السنوي" value={value.yearlyPrice === null ? '' : String(value.yearlyPrice)}
        onValueChange={price => onChange({ yearlyPrice: price === '' ? null : Number(price) })} />
      <Input {...fields} label="مدة الاشتراك السنوي (بالأيام)" min={1} value={String(value.yearlyDurationDays)}
        onValueChange={days => onChange({ yearlyDurationDays: Number(days) })} />
    </div>
  );
}

function Preview({ plan, active }: {plan: Terms & {product:string;name:string;features:string;aiRequestsLimit:number;showOnLanding:boolean};active?:number}) {
 return <section aria-label="معاينة الباقة" className="office-panel grid gap-2">
   <h3 className="font-bold">معاينة الباقة · {plan.showOnLanding ? 'على الموقع عند التفعيل' : 'داخل التطبيق فقط'}</h3>
   <b>{plan.name || 'اسم الباقة'} · {plan.price} ج.م لمدة {plan.durationDays} يوم</b>
   {plan.yearlyPrice != null && <p>سنوي · {plan.yearlyPrice} ج.م لمدة {plan.yearlyDurationDays} يوم</p>}
   <p>{plan.product === 'Office' ? 'إدارة المكتب فقط بدون نقاط' : plan.aiRequestsLimit + ' نقطة مشتركة بين أدوات الذكاء الاصطناعي وإدارة المكتب مشمولة مجانًا'}</p>
   <ul>{benefits(plan.features).map(f => <li key={f}>{f}</li>)}</ul>
   {active !== undefined && <strong>المشتركون الساري اشتراكهم · {active.toLocaleString('ar-EG')} · {plan.product !== 'Office' && 'تعديل النقاط يؤثر على رصيدهم. '}تغيير السعر يسري على الطلبات الجديدة.</strong>}
   {plan.product !== 'Office' && <PointEstimate balance={plan.aiRequestsLimit}/>}
 </section>;
}

const PlansAndReview = () => {
 const dispatch = useAppDispatch();
 const { list: plans, isLoading, error } = useAppSelector(
 (state) => state.plans
 );
 const { isOpen, onOpen, onOpenChange } = useDisclosure();
 const { isOpen: isCreateOpen, onOpen: onCreateOpen, onOpenChange: onCreateOpenChange } = useDisclosure();
 const [archivingPlanId, setArchivingPlanId] = useState<number | null>(null);
 const [restoringPlanId, setRestoringPlanId] = useState<number | null>(null);
 const [schedule, setSchedule] = useState({day:'', basic:'', yearly:''});
 const [editingPlan, setEditingPlan] = useState<TSubscription | null>(null);
 const [searchQuery, setSearchQuery] = useState("");
 const [product, setProduct] = useState("");
 const [statusFilter, setStatusFilter] = useState("");
  const [formState, setFormState] = useState({
  product: "AI",
  name:"",
  price: 0,
  features:"",
  aiRequestsLimit: 0,
  durationDays: 0,
  isActive: true,
  isPopular: false,
  showOnLanding: false,
  yearlyPrice: null as number | null,
  yearlyDurationDays: 365,
  });
  const [createFormState, setCreateFormState] = useState({
  product: "AI",
  name:"",
  price: 0,
  features:"",
  aiRequestsLimit: 0,
  durationDays: 30,
  isPopular: false,
  showOnLanding: false,
  yearlyPrice: null as number | null,
  yearlyDurationDays: 365,
  });

 useEffect(() => {
 dispatch(fetchPlans());
 }, [dispatch]);

 const handleOpenEdit = (plan: TSubscription) => {
 setEditingPlan(plan);
 setSchedule({day:plan.priceChangeDay || '', basic:String(plan.nextPrice ?? ''), yearly:String(plan.nextYearlyPrice ?? '')});
  setFormState({
  product: plan.product ?? "AI",
  name: plan.name,
  price: plan.price,
  features: plan.features,
  aiRequestsLimit: plan.aiRequestsLimit,
  durationDays: plan.durationDays,
  isActive: plan.isActive,
  isPopular: plan.isPopular ?? false,
  showOnLanding: plan.showOnLanding ?? false,
  yearlyPrice: plan.yearlyPrice ?? null,
  yearlyDurationDays: plan.yearlyDurationDays ?? 365,
  });
 onOpen();
 };

 const handleSubmit = () => {
 if (!editingPlan || !validTerms(formState)) return;
 const today = new Intl.DateTimeFormat('sv-SE', { timeZone:'Africa/Cairo' }).format(new Date());
 if ((schedule.basic || schedule.yearly || schedule.day) && (schedule.day <= today ||
   (!schedule.basic && !schedule.yearly) || formState.price <= 0 ||
   (schedule.basic && !(Number(schedule.basic)>0)) ||
   (schedule.yearly && (!formState.yearlyPrice || !(Number(schedule.yearly)>0))))) {
   showErrorToast('اختر تاريخًا بعد اليوم وسعرًا موجبًا لمدة متاحة، أو ألغِ الجدولة.');
   return;
 }
 dispatch(
 updatePlan({
 id: editingPlan.id,
 changeSchedule:true,priceChangeDay:schedule.day || null,
 nextPrice:schedule.basic ? Number(schedule.basic) : null,
 nextYearlyPrice:schedule.yearly ? Number(schedule.yearly) : null,
 ...formState,
 })
 ).then((result) => {
 if (updatePlan.fulfilled.match(result)) {
 dispatch(fetchPlans());
 onOpenChange();
 }
 });
 };

 const handleCreateSubmit = () => {
 if (!validTerms(createFormState)) return;
 dispatch(createPlan(createFormState)).then((result) => {
 if (createPlan.fulfilled.match(result)) {
 onCreateOpenChange();
  setCreateFormState({
  product: "AI",
  name:"",
  price: 0,
  features:"",
  aiRequestsLimit: 0,
  durationDays: 30,
  isPopular: false,
  showOnLanding: false,
  yearlyPrice: null as number | null,
  yearlyDurationDays: 365,
  });
 }
 });
 };

  const handleArchive = (planId: number) => {
  setArchivingPlanId(planId);
  };

  const confirmArchive = () => {
  if (archivingPlanId != null) {
  dispatch(archivePlan(archivingPlanId));
  }
  setArchivingPlanId(null);
  };

  const handleRestore = (planId: number) => {
  setRestoringPlanId(planId);
  };

  const confirmRestore = () => {
  if (restoringPlanId != null) {
  dispatch(restorePlan(restoringPlanId));
  }
  setRestoringPlanId(null);
  };

  const filteredPlans = plans.filter((plan) => {
  const matchesStatus = statusFilter ==="active"
  ? plan.isActive
  : statusFilter ==="archived"
  ? !plan.isActive
  : true;
  const matchesSearch = recordMatchesAdminSearch(searchQuery, [
  plan.name,
  plan.features,
  plan.price,
  plan.yearlyPrice,
  plan.aiRequestsLimit,
  plan.durationDays,
  plan.isActive ?"نشطة" :"مؤرشفة",
  ]);
  return matchesStatus && matchesSearch && (!product || (plan.product ?? "AI") === product);
  });

  const planCards = filteredPlans.map((plan) => ({
  id: plan.id,
  priceChangeDay:plan.priceChangeDay,nextPrice:plan.nextPrice,nextYearlyPrice:plan.nextYearlyPrice,activeSubscribers:plan.activeSubscribers,
  product: plan.product ?? "AI",
  name: plan.name,
  price: plan.price,
  yearlyPrice: plan.yearlyPrice ?? null,
  yearlyDurationDays: plan.yearlyDurationDays ?? 365,
  duration: `${plan.durationDays} يوم`,
  aiRequestsLimit: plan.aiRequestsLimit,
  features: benefits(plan.features),
  isActive: plan.isActive,
  }));
  const isFiltering = Boolean(searchQuery.trim() || statusFilter);

 if (isLoading && plans.length === 0) {
 return (
 <section className="pb-20">
 <Container>
 <HeadTitle title="الباقات والتقييمات" />
 <LoadingState variant="cards" />
 </Container>
 </section>
 );
 }

 return (
 <section className="pb-20">
 <Container>
 <OfficeHeading title="الباقات والتقييمات" action={
   <OfficeButton icon={Plus} onClick={onCreateOpen}>إنشاء خطة جديدة</OfficeButton>
 } />
 <OfficePolicy ready={plans.some(p => p.product === "Office" && p.isActive && p.price > 0)} />
 <AdminFilterToolbar
 searchValue={searchQuery}
 onSearchChange={setSearchQuery}
 searchPlaceholder="ابحث باسم الخطة أو المميزات..."
 totalCount={plans.length}
 filteredCount={filteredPlans.length}
 isFiltering={isFiltering || !!product}
 onReset={() => {
 setSearchQuery("");
 setStatusFilter(""); setProduct("");
 }}
 filters={[
 { key:"product",label:"نوع الاشتراك",value:product,onChange:setProduct,options:[
 {value:"",label:"كل الباقات"},{value:"Office",label:"المكتب فقط"},{value:"AI",label:"الذكاء الاصطناعي"}]},
 {
 key:"status",
 label:"حالة الخطة",
 value: statusFilter,
 onChange: setStatusFilter,
 options: [
 { value:"", label:"الكل" },
 { value:"active", label:"نشطة" },
 { value:"archived", label:"مؤرشفة" },
 ],
 },
 ]}
 />
 <div className="admin-plans-grid">
 {error && plans.length === 0 ? (
 <div className="w-full flex flex-col items-center justify-center min-h-[30vh] gap-2">
 <p className="text-lg text-[var(--danger-color)]">حدث خطأ أثناء تحميل الخطط</p>
 <p className="text-sm app-text-subtle">{error}</p>
 <Button color="primary" variant="flat" onPress={() => dispatch(fetchPlans())}>
 إعادة المحاولة
 </Button>
 </div>
 ) : plans.length === 0 && !isLoading ? (
 <div className="w-full flex flex-col items-center justify-center min-h-[30vh] gap-2">
 <p className="text-lg app-text-subtle">لا توجد خطط اشتراك</p>
 <p className="text-sm app-text-subtle">أنشئ خطة جديدة باستخدام الزر أعلاه</p>
 </div>
 ) : filteredPlans.length === 0 ? (
 <div className="w-full flex flex-col items-center justify-center min-h-[30vh] gap-2">
 <p className="text-lg app-text-subtle">لا توجد خطط مطابقة للفلاتر الحالية</p>
 </div>
 ) : (
 planCards.map((plan) => (
 <div key={plan.id} className="admin-plan-item">
  <SubscriptionPlanCard
  plan={plan}
  onEdit={() => handleOpenEdit(plans.find((p) => p.id === plan.id)!)}
  onArchive={() => handleArchive(plan.id)}
  onRestore={() => handleRestore(plan.id)}
  />
 </div>
 ))
 )}
 </div>
 </Container>

 {/* Edit Plan Modal */}
 <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="2xl" scrollBehavior="inside" backdrop="blur" placement="center" classNames={{ base: "office-dialog plan-editor mx-4 my-4" }}>
 <ModalContent>
 <ModalHeader className="flex flex-col gap-1">تعديل الخطة</ModalHeader>
 <ModalBody>
 <div className="flex flex-col gap-4 pb-2">
 <strong>{formState.product === 'Office' ? 'إدارة المكتب فقط' : 'ذكاء اصطناعي يشمل إدارة المكتب'}</strong>
 <Input labelPlacement="outside" placeholder=" " variant="bordered"
 label="اسم الخطة"
 value={formState.name}
 onChange={(e) => setFormState({ ...formState, name: e.target.value })}
 />
 <PlanTerms value={formState} onChange={changes => setFormState(current => ({ ...current, ...changes }))} />
 {(formState.price > 0 || schedule.day) && <fieldset className="grid gap-3">
   <legend className="font-bold">تغيير السعر في موعد لاحق</legend>
   <p>اختياري. يبدأ السعر في أول اليوم بتوقيت القاهرة. اترك السعر الذي لن يتغيّر فارغًا.</p>
   <Input type="date" labelPlacement="outside" variant="bordered" label="تاريخ سريان السعر" value={schedule.day} onValueChange={day=>setSchedule({...schedule,day})}/>
   <div className="grid gap-4 sm:grid-cols-2">
     <Input labelPlacement="outside" variant="bordered" placeholder="بدون تغيير" label="السعر الأساسي القادم" type="number" min={0.01} step="0.01" value={schedule.basic} onValueChange={basic=>setSchedule({...schedule,basic})}/>
     {!!formState.yearlyPrice && <Input labelPlacement="outside" variant="bordered" placeholder="بدون تغيير" label="السعر السنوي القادم" type="number" min={0.01} step="0.01" value={schedule.yearly} onValueChange={yearly=>setSchedule({...schedule,yearly})}/>}
   </div>
   {(schedule.day || schedule.basic || schedule.yearly) && <button className="admin-link" type="button" onClick={()=>setSchedule({day:'',basic:'',yearly:''})}>إلغاء الجدولة عند الحفظ</button>}
 </fieldset>}
 {formState.product !== "Office" && <>
 <Input labelPlacement="outside" placeholder=" " variant="bordered"
 type="number"
 label="نقاط الذكاء الاصطناعي في الباقة"
 value={String(formState.aiRequestsLimit)}
 onChange={(e) => setFormState({ ...formState, aiRequestsLimit: Number(e.target.value) })}
 />

 </>}
 <Textarea labelPlacement="outside" placeholder=" " variant="bordered"
 label="المميزات (مفصولة بفواصل)"
 minRows={3}
 value={formState.features}
 onChange={(e) => setFormState({ ...formState, features: e.target.value })}
 />
 <Preview plan={formState} active={editingPlan?.activeSubscribers} />
  <div className="flex flex-wrap gap-4">
  <Checkbox
  isSelected={formState.isActive}
  onValueChange={(isSelected) => setFormState({ ...formState, isActive: isSelected })}
  >
  نشطة
  </Checkbox>
  <Checkbox
 isSelected={formState.isPopular}
 onValueChange={(isSelected) => setFormState({ ...formState, isPopular: isSelected })}
 >
 تمييز الباقة كالأكثر طلبًا
 </Checkbox>
 <Checkbox
 isSelected={formState.showOnLanding}
 onValueChange={(isSelected) => setFormState({ ...formState, showOnLanding: isSelected })}
 >
 عرض الباقة على الموقع
 </Checkbox>
 </div>
 </div>
 </ModalBody>
 <ModalFooter>
 <OfficeButton onClick={handleSubmit} disabled={isLoading}>
 حفظ التعديلات
 </OfficeButton>
 </ModalFooter>
 </ModalContent>
 </Modal>

 {/* Create Plan Modal */}
 <Modal isOpen={isCreateOpen} onOpenChange={onCreateOpenChange} size="2xl" scrollBehavior="inside" backdrop="blur" placement="center" classNames={{ base: "office-dialog plan-editor mx-4 my-4" }}>
 <ModalContent>
 <ModalHeader className="flex flex-col gap-1">إنشاء خطة جديدة</ModalHeader>
 <ModalBody>
 <div className="flex flex-col gap-4 pb-2">
 <label className="flex flex-col gap-2 font-bold">نوع الاشتراك
   <select className="rounded-lg bg-default-100 p-3" value={createFormState.product}
     onChange={e => setCreateFormState({...createFormState,product:e.target.value,aiRequestsLimit:0})}>
     <option value="AI">ذكاء اصطناعي يشمل إدارة المكتب</option>
     <option value="Office">إدارة المكتب فقط</option>
   </select>
 </label>
 <Input labelPlacement="outside" placeholder=" " variant="bordered"
 label="اسم الخطة"
 value={createFormState.name}
 onChange={(e) => setCreateFormState({ ...createFormState, name: e.target.value })}
 />
 <PlanTerms value={createFormState} onChange={changes => setCreateFormState(current => ({ ...current, ...changes }))} />
 {createFormState.product !== "Office" && <>
 <Input labelPlacement="outside" placeholder=" " variant="bordered"
 type="number"
 label="نقاط الذكاء الاصطناعي في الباقة"
 value={String(createFormState.aiRequestsLimit)}
 onChange={(e) => setCreateFormState({ ...createFormState, aiRequestsLimit: Number(e.target.value) })}
 />

 </>}
 <Textarea labelPlacement="outside" placeholder=" " variant="bordered"
 label="المميزات (مفصولة بفواصل)"
 minRows={3}
 value={createFormState.features}
 onChange={(e) => setCreateFormState({ ...createFormState, features: e.target.value })}
 />
 <Preview plan={createFormState} />
  <div className="flex flex-wrap gap-4">
  <Checkbox
  isSelected={createFormState.isPopular}
  onValueChange={(isSelected) => setCreateFormState({ ...createFormState, isPopular: isSelected })}
  >
 تمييز الباقة كالأكثر طلبًا
 </Checkbox>
 <Checkbox
 isSelected={createFormState.showOnLanding}
 onValueChange={(isSelected) => setCreateFormState({ ...createFormState, showOnLanding: isSelected })}
 >
 عرض الباقة على الموقع
 </Checkbox>
 </div>
 </div>
 </ModalBody>
 <ModalFooter>
 <OfficeButton onClick={handleCreateSubmit} disabled={isLoading}>
 إنشاء الخطة
 </OfficeButton>
 </ModalFooter>
 </ModalContent>
 </Modal>

  {/* Archive Confirmation - Branded ConfirmDialog */}
  <ConfirmDialog
  isOpen={archivingPlanId !== null}
  onClose={() => setArchivingPlanId(null)}
  onConfirm={confirmArchive}
  title="أرشفة الخطة"
  description="هل أنت متأكد من أرشفة هذه الخطة؟"
  confirmText="أرشفة"
  cancelText="إلغاء"
  danger
  />

  {/* Restore Confirmation - Branded ConfirmDialog */}
  <ConfirmDialog
  isOpen={restoringPlanId !== null}
  onClose={() => setRestoringPlanId(null)}
  onConfirm={confirmRestore}
  title="استعادة الخطة"
  description="هل أنت متأكد من استعادة هذه الخطة وجعلها نشطة مرة أخرى؟"
  confirmText="استعادة"
  cancelText="إلغاء"
  />
  </section>
 );
};

export default PlansAndReview;
