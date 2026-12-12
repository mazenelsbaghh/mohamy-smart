import { OfficeContext, OfficeHeader, OfficeSteps, OfficeButton } from '../../components/office/OfficeUI';
import { ArrowLeft, Calculator } from 'lucide-react';
import { Checkbox, Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@heroui/react';
import { CustomCard, CustomInput, Container, tableClassNames } from '@mohamy/shared-ui';
import './CourtFeesCalculator.css';
import { useMemo, useRef, useState } from 'react';

import usePageTitle from '../../hooks/usePageTitle';

import {
 CIVIL_UNKNOWN_OPTIONS,
 COURT_FEE_SECTIONS,
 JUDGMENT_ANNOUNCEMENT_OPTIONS,
 TREASURY_SUPPLY_OPTIONS,
} from './engine/courtFeesData';
import type {
 CivilUnknownKind,
 CourtFeesFormValues,
 ExecutionRound,
 ExecutionScope,
 FeeToolId,
 InterestNature,
 JudgmentAnnouncementKind,
 MaintenanceMode,
 TreasurySupplyKind,
} from './engine/courtFeesTypes';
import { calculateCourtFees } from './engine/courtFesEngine';
import { parseCalculatorAmount } from './calculatorAmount';

const today = new Date().toISOString().slice(0, 10);

const initialValues: CourtFeesFormValues = {
 lawsuitAmount: 0,
 civilUnknownKind: 'urgent-partial',
 executionAmount: 1000,
 executionScope: 'total',
 executionRound: 'first',
 includeExecutionFixed: true,
 includeExecutionPowerOfAttorney: true,
 includeExecutionMartyrStamp: true,
 interestAmount: 1000,
 interestYears: 0,
 interestNature: 'civil',
 treasuryCollectedAmount: 2000,
 treasuryPrincipalAmount: 1000,
 treasuryExecutionCount: 1,
 treasuryKind: 'partial',
 maintenanceMonthlyAmount: 1000,
 maintenanceFrom: today,
 maintenanceTo: today,
 maintenanceMode: 'first',
 depositAmount: 1000,
 depositMode: 'deducted',
 warningDefendants: 1,
 warningRolls: 1,
 warningLinkedDefendants: false,
 judgmentRolls: 100,
 judgmentRecipients: 2,
 judgmentKind: 'civil-appeal',
 certificateCount: 5,
 certificateYears: 10,
 certificatePersons: 2,
 certificateStakeholder: false,
 includeCertifiedPaper: false,
 officialCopyPapers: 10,
 officialCopyCount: 2,
 officialCopyStakeholder: true,
 includeOfficialCertifiedPaper: false,
};

const formatCurrency = (value: number): string =>
 value.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const toNumber = (value: string): number => Math.max(Number.parseFloat(value) || 0, 0);
const toInteger = (value: string): number => Math.max(Math.trunc(Number.parseFloat(value) || 0), 0);

const toolAmountFields = {
 'civil-known': ['lawsuitAmount'],
 'family-known': ['lawsuitAmount'],
 'execution-basic': ['executionAmount'],
 'execution-interest': ['interestAmount'],
 'treasury-supply': ['treasuryCollectedAmount', 'treasuryPrincipalAmount'],
 'maintenance-arrears': ['maintenanceMonthlyAmount'],
 deposit: ['depositAmount'],
} as const satisfies Partial<Record<FeeToolId, readonly (keyof CourtFeesFormValues)[]>>;

type AmountField = (typeof toolAmountFields)[keyof typeof toolAmountFields][number];
const amountFieldsByTool: Partial<Record<FeeToolId, readonly AmountField[]>> = toolAmountFields;

function calculationBasis(tool: FeeToolId, values: CourtFeesFormValues): string {
 const money = (amount: number) => `${formatCurrency(amount)} ج.م`;
 const count = (number: number) => number.toLocaleString('ar-EG');
 const round = (mode: ExecutionRound) => mode === 'first' ? 'أول مرة' : 'إعادة تنفيذ';
 const paper = (insured: boolean) => insured ? 'بورق مؤمّن' : 'بدون ورق مؤمّن';
 const applicant = (stakeholder: boolean) => stakeholder ? 'من ذوي الشأن' : 'من غير ذوي الشأن';
 switch (tool) {
 case 'civil-known':
 case 'family-known':
   return `قيمة الدعوى ${money(values.lawsuitAmount)}`;
 case 'civil-unknown':
   return CIVIL_UNKNOWN_OPTIONS.find(option => option.id === values.civilUnknownKind)!.label;
 case 'execution-basic': {
   const scope = { total: 'كلي', partial: 'جزئي', sharia: 'شرعي' }[values.executionScope];
   const extras = [
     values.includeExecutionFixed && 'الرسم الثابت',
     values.includeExecutionPowerOfAttorney && 'دمغة التوكيل',
     values.includeExecutionMartyrStamp && 'دمغة الشهيد',
   ].filter(Boolean).join('، ');
   return [money(values.executionAmount), `تنفيذ ${scope}`, round(values.executionRound), extras].filter(Boolean).join(' · ');
 }
 case 'execution-interest':
   return `${money(values.interestAmount)} · عدد السنوات ${count(values.interestYears)} · تنفيذ ${values.interestNature === 'civil' ? 'مدني' : 'شرعي'}`;
 case 'treasury-supply':
   return `${TREASURY_SUPPLY_OPTIONS.find(option => option.id === values.treasuryKind)!.label} · المحصّل ${money(values.treasuryCollectedAmount)} · الأصل ${money(values.treasuryPrincipalAmount)} · مرات التنفيذ ${count(values.treasuryExecutionCount)}`;
 case 'maintenance-arrears':
   return `${money(values.maintenanceMonthlyAmount)} شهريًا · من ${values.maintenanceFrom} إلى ${values.maintenanceTo} · ${round(values.maintenanceMode)}`;
 case 'deposit':
   return `${money(values.depositAmount)} · ${values.depositMode === 'requester' ? 'على عاتق الطالب' : 'خصمًا من المبلغ المعروض'}`;
 case 'simple-warning':
   return `المنذر إليهم ${count(values.warningDefendants)} · رولات الإنذار ${count(values.warningRolls)} · ${values.warningLinkedDefendants ? 'مع ارتباط المنذر إليهم' : 'بدون ارتباط'}`;
 case 'judgment-announcement':
   return `${JUDGMENT_ANNOUNCEMENT_OPTIONS.find(option => option.id === values.judgmentKind)!.label} · رولات الحكم ${count(values.judgmentRolls)} · المعلن إليهم ${count(values.judgmentRecipients)}`;
 case 'certificate':
   return `الشهادات ${count(values.certificateCount)} · السنوات ${count(values.certificateYears)} · الأفراد ${count(values.certificatePersons)} · ${applicant(values.certificateStakeholder)} · ${paper(values.includeCertifiedPaper)}`;
 case 'official-copy':
   return `الأوراق ${count(values.officialCopyPapers)} · الصور ${count(values.officialCopyCount)} · ${applicant(values.officialCopyStakeholder)} · ${paper(values.includeOfficialCertifiedPaper)}`;
 }
}

interface Choice<T extends string> {
 id: T;
 label: string;
}

interface ChoiceGroupProps<T extends string> {
 label: string;
 value: T;
 options: Array<Choice<T>>;
 onChange: (value: T) => void;
 columns?: 'two' | 'three';
}

function ChoiceGroup<T extends string>({ label, value, options, onChange, columns = 'two' }: ChoiceGroupProps<T>) {
 return (
 <div className="fee-choice-block">
 <span className="fee-choice-label">{label}</span>
 <div className={`fee-choice-grid is-${columns}`}>
 {options.map(option => (
 <button
 key={option.id}
 type="button"
 className={`fee-choice ${value === option.id ? 'is-active' : ''}`}
 onClick={() => onChange(option.id)}
 >
 {option.label}
 </button>
 ))}
 </div>
 </div>
 );
}

const CourtFeesCalculator = () => {
 usePageTitle('تقدير الرسوم القضائية');
 const [screen,setScreen]=useState(0);
 const [activeToolId, setActiveToolId] = useState<FeeToolId | ''>('');
 const [values, setValues] = useState<CourtFeesFormValues>(initialValues);
 const [showInputErrors, setShowInputErrors] = useState(false);
 const [amountText, setAmountText] = useState<Partial<Record<AmountField, string>>>({ lawsuitAmount: '' });
 const kindSelect = useRef<HTMLSelectElement>(null);
 const formRef = useRef<HTMLFormElement>(null);

 const invalidAmount = activeToolId
   ? amountFieldsByTool[activeToolId]?.find(field => {
       const text = amountText[field];
       return (text !== undefined && parseCalculatorAmount(text) === null) ||
         (field === 'lawsuitAmount' && values.lawsuitAmount <= 0);
     })
   : undefined;
 const result = useMemo(() => screen === 2 && activeToolId
   ? calculateCourtFees({ toolId: activeToolId, values })
   : null, [activeToolId, screen, values]);
 const basis = activeToolId && result ? calculationBasis(activeToolId, values) : '';

 const changeScreen = (step: number) => {
   if (step > 0 && !activeToolId) {
     setShowInputErrors(true);
     kindSelect.current?.focus();
     return;
   }
   if (step === 2 && invalidAmount) {
     setShowInputErrors(true);
     const input = formRef.current?.elements.namedItem(invalidAmount);
     if (input instanceof HTMLInputElement) input.focus();
     return;
   }
   setShowInputErrors(false);
   setScreen(step);
 };

 const setValue = <K extends keyof CourtFeesFormValues>(key: K, value: CourtFeesFormValues[K]) => {
 setValues(current => ({ ...current, [key]: value }));
 };

 const amountProps = (field: AmountField) => ({
   name: field,
   inputMode: 'decimal' as const,
   value: amountText[field] ?? String(initialValues[field]),
   'aria-invalid': showInputErrors && field === invalidAmount,
   'aria-describedby': showInputErrors && field === invalidAmount ? 'fees-estimate-error' : undefined,
   onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
     const value = event.target.value;
     setAmountText(current => ({ ...current, [field]: value }));
     setValue(field, parseCalculatorAmount(value) ?? 0);
   },
 });

 const renderAmount = (field: AmountField, label: string) => (
   <CustomInput label={label} type="text" isInvalid={showInputErrors && field === invalidAmount} {...amountProps(field)}/>
 );

 const setExecutionScope = (scope: ExecutionScope) => {
 setValues(current => ({
 ...current,
 executionScope: scope,
 includeExecutionFixed: true,
 includeExecutionMartyrStamp: scope !== 'sharia' && current.executionRound === 'first',
 }));
 };

 const setExecutionRound = (round: ExecutionRound) => {
 setValues(current => ({
 ...current,
 executionRound: round,
 includeExecutionFixed: true,
 includeExecutionMartyrStamp: current.executionScope !== 'sharia' && round === 'first',
 }));
 };

 const renderInputs = () => {
 switch (activeToolId) {
 case '':
 case 'civil-known':
 case 'family-known':
 return (
 <label className="office-field">
   قيمة المطالبة بالجنيه
   <input type="text" placeholder="أدخل القيمة" {...amountProps('lawsuitAmount')}/>
 </label>
 );

 case 'civil-unknown':
 return (
 <ChoiceGroup<CivilUnknownKind>
 label="اختر الدعوى"
 value={values.civilUnknownKind}
 options={CIVIL_UNKNOWN_OPTIONS}
 onChange={(value) => setValue('civilUnknownKind', value)}
 columns="three"
 />
 );

 case 'execution-basic':
 return (
 <>
 <div className="fee-form-grid">
 {renderAmount('executionAmount', 'المبلغ')}
 </div>
 <ChoiceGroup<ExecutionScope>
 label="نوع التنفيذ"
 value={values.executionScope}
 options={[
 { id: 'total', label: 'كلي' },
 { id: 'partial', label: 'جزئي' },
 { id: 'sharia', label: 'تنفيذ شرعي' },
 ]}
 onChange={setExecutionScope}
 />
 <ChoiceGroup<ExecutionRound>
 label="المرة"
 value={values.executionRound}
 options={[
 { id: 'first', label: 'أول مرة' },
 { id: 'repeat', label: 'إعادة' },
 ]}
 onChange={setExecutionRound}
 />
 <div className="fee-checkbox-grid">
 <Checkbox isSelected={values.includeExecutionFixed} onValueChange={(checked) => setValue('includeExecutionFixed', checked)}>ثابت</Checkbox>
 <Checkbox isSelected={values.includeExecutionPowerOfAttorney} onValueChange={(checked) => setValue('includeExecutionPowerOfAttorney', checked)}>دمغة توكيل</Checkbox>
 <Checkbox isSelected={values.includeExecutionMartyrStamp} onValueChange={(checked) => setValue('includeExecutionMartyrStamp', checked)}>دمغة الشهيد</Checkbox>
 </div>
 </>
 );

 case 'execution-interest':
 return (
 <>
 <div className="fee-form-grid">
 {renderAmount('interestAmount', 'المبلغ المنفذ به')}
 <CustomInput
 type="number"
 label="المدة بالسنوات"
 value={values.interestYears.toString()}
 onChange={(event) => setValue('interestYears', toNumber(event.target.value))}
 />
 </div>
 <ChoiceGroup<InterestNature>
 label="طبيعة التنفيذ"
 value={values.interestNature}
 options={[
 { id: 'civil', label: 'مدني' },
 { id: 'sharia', label: 'شرعي' },
 ]}
 onChange={(value) => setValue('interestNature', value)}
 />
 </>
 );

 case 'treasury-supply':
 return (
 <>
 <div className="fee-form-grid">
 {renderAmount('treasuryCollectedAmount', 'المبلغ المحصل')}
 {renderAmount('treasuryPrincipalAmount', 'أصل المبلغ')}
 <CustomInput
 type="number"
 label="عدد مرات التنفيذ"
 value={values.treasuryExecutionCount.toString()}
 onChange={(event) => setValue('treasuryExecutionCount', toInteger(event.target.value))}
 />
 </div>
 <ChoiceGroup<TreasurySupplyKind>
 label="نوع التوريد"
 value={values.treasuryKind}
 options={TREASURY_SUPPLY_OPTIONS}
 onChange={(value) => setValue('treasuryKind', value)}
 />
 </>
 );

 case 'maintenance-arrears':
 return (
 <>
 <div className="fee-form-grid">
 {renderAmount('maintenanceMonthlyAmount', 'النفقة الشهرية')}
 <CustomInput
 type="date"
 label="ابتداء من"
 value={values.maintenanceFrom}
 onChange={(event) => setValue('maintenanceFrom', event.target.value)}
 />
 <CustomInput
 type="date"
 label="حتى"
 value={values.maintenanceTo}
 onChange={(event) => setValue('maintenanceTo', event.target.value)}
 />
 </div>
 <ChoiceGroup<MaintenanceMode>
 label="نوع الرسم"
 value={values.maintenanceMode}
 options={[
 { id: 'first', label: 'تنفيذ' },
 { id: 'repeat', label: 'إعادة' },
 ]}
 onChange={(value) => setValue('maintenanceMode', value)}
 />
 </>
 );

 case 'deposit':
 return (
 <>
 <div className="fee-form-grid">
 {renderAmount('depositAmount', 'المبلغ المعروض')}
 </div>
 <ChoiceGroup
 label="طريقة التحميل"
 value={values.depositMode}
 options={[
 { id: 'requester', label: 'على عاتق الطالب' },
 { id: 'deducted', label: 'خصما من المبلغ المعروض' },
 ]}
 onChange={(value) => setValue('depositMode', value)}
 />
 </>
 );

 case 'simple-warning':
 return (
 <>
 <div className="fee-form-grid">
 <CustomInput
 type="number"
 label="عدد المنذر إليهم"
 value={values.warningDefendants.toString()}
 onChange={(event) => setValue('warningDefendants', toInteger(event.target.value))}
 />
 <CustomInput
 type="number"
 label="عدد رولات الإنذار"
 value={values.warningRolls.toString()}
 onChange={(event) => setValue('warningRolls', toInteger(event.target.value))}
 />
 </div>
 <div className="fee-checkbox-grid">
 <Checkbox isSelected={values.warningLinkedDefendants} onValueChange={(checked) => setValue('warningLinkedDefendants', checked)}>
 حالة ارتباط المنذر إليهم
 </Checkbox>
 </div>
 </>
 );

 case 'judgment-announcement':
 return (
 <>
 <div className="fee-form-grid">
 <CustomInput
 type="number"
 label="عدد رولات الحكم"
 value={values.judgmentRolls.toString()}
 onChange={(event) => setValue('judgmentRolls', toInteger(event.target.value))}
 />
 <CustomInput
 type="number"
 label="عدد المعلن إليهم"
 value={values.judgmentRecipients.toString()}
 onChange={(event) => setValue('judgmentRecipients', toInteger(event.target.value))}
 />
 </div>
 <ChoiceGroup<JudgmentAnnouncementKind>
 label="نوع الحكم"
 value={values.judgmentKind}
 options={JUDGMENT_ANNOUNCEMENT_OPTIONS}
 onChange={(value) => setValue('judgmentKind', value)}
 />
 </>
 );

 case 'certificate':
 return (
 <>
 <div className="fee-form-grid">
 <CustomInput
 type="number"
 label="عدد الشهادات"
 value={values.certificateCount.toString()}
 onChange={(event) => setValue('certificateCount', toInteger(event.target.value))}
 />
 <CustomInput
 type="number"
 label="عدد السنوات"
 value={values.certificateYears.toString()}
 onChange={(event) => setValue('certificateYears', toInteger(event.target.value))}
 />
 <CustomInput
 type="number"
 label="عدد الأفراد"
 value={values.certificatePersons.toString()}
 onChange={(event) => setValue('certificatePersons', toInteger(event.target.value))}
 />
 </div>
 <ChoiceGroup
 label="صفة الطالب"
 value={values.certificateStakeholder ? 'stakeholder' : 'other'}
 options={[
 { id: 'stakeholder', label: 'ذوي الشأن' },
 { id: 'other', label: 'غير ذوي الشأن' },
 ]}
 onChange={(value) => setValue('certificateStakeholder', value === 'stakeholder')}
 />
 <div className="fee-checkbox-grid">
 <Checkbox isSelected={values.includeCertifiedPaper} onValueChange={(checked) => setValue('includeCertifiedPaper', checked)}>ورق مؤمن</Checkbox>
 </div>
 </>
 );

 case 'official-copy':
 return (
 <>
 <div className="fee-form-grid">
 <CustomInput
 type="number"
 label="عدد الأوراق"
 value={values.officialCopyPapers.toString()}
 onChange={(event) => setValue('officialCopyPapers', toInteger(event.target.value))}
 />
 <CustomInput
 type="number"
 label="عدد الصور"
 value={values.officialCopyCount.toString()}
 onChange={(event) => setValue('officialCopyCount', toInteger(event.target.value))}
 />
 </div>
 <ChoiceGroup
 label="صفة الطالب"
 value={values.officialCopyStakeholder ? 'stakeholder' : 'other'}
 options={[
 { id: 'stakeholder', label: 'ذوي الشأن' },
 { id: 'other', label: 'غير ذوي الشأن' },
 ]}
 onChange={(value) => setValue('officialCopyStakeholder', value === 'stakeholder')}
 />
 <div className="fee-checkbox-grid">
 <Checkbox isSelected={values.includeOfficialCertifiedPaper} onValueChange={(checked) => setValue('includeOfficialCertifiedPaper', checked)}>ورق مؤمن</Checkbox>
 </div>
 </>
 );

 default:
 return null;
 }
 };

 const resultRows = result ? [
 ...result.fees.map((fee, index) => (
 <TableRow key={`${fee.label}-${index}`} className={fee.tone ? `fee-row-${fee.tone}` : undefined}>
 <TableCell>{fee.label}</TableCell>
 <TableCell>{formatCurrency(fee.amount)} ج.م</TableCell>
 </TableRow>
 )),

 ...(result.totalPaid !== null && result.totalPaid !== result.totalFees ? [
 <TableRow key="total-paid" className="fee-row-success total-paid-row">
 <TableCell>إجمالي المدفوع</TableCell>
 <TableCell>{formatCurrency(result.totalPaid)} ج.م</TableCell>
 </TableRow>,
 ] : []),
 ] : [];

 return (
 <section className="court-fees-calculator office-reference-frame">
 <Container>
 <OfficeHeader title="تقدير الرسوم القضائية" trail="أدوات المكتب" />

 <div className="office-split"><div className="office-panel fee-estimate-panel office-reference-steps"><OfficeSteps active={screen} onChange={changeScreen} labels={['نوع الدعوى','بيانات التقدير','التفصيل']}/>
 {screen < 2 && <form ref={formRef} className="office-calculation-form office-reference-fields" onSubmit={event => {
   event.preventDefault();
   changeScreen(2);
 }} noValidate>
   <h2>بيانات الدعوى</h2>
   <div className="office-field">
     <label htmlFor="court-fee-type">نوع الدعوى</label>
     <select id="court-fee-type" ref={kindSelect} value={activeToolId} aria-invalid={showInputErrors && !activeToolId}
       aria-describedby={showInputErrors && !activeToolId ? 'fees-estimate-error' : undefined}
       onChange={event => {
         setActiveToolId(event.target.value as FeeToolId);
         setShowInputErrors(false);
         setScreen(1);
       }}>
       <option value="" disabled>اختر النوع</option>
       {COURT_FEE_SECTIONS.map(section => <optgroup key={section.id} label={section.title}>
         {section.tools.map(tool => <option key={tool.id} value={tool.id}>{tool.title}</option>)}
       </optgroup>)}
     </select>
   </div>
   <div className="fee-form">{renderInputs()}</div>
   {showInputErrors && (!activeToolId || invalidAmount) && (
     <p className="fee-form-error" id="fees-estimate-error" role="alert">
       {!activeToolId ? 'اختر نوع الدعوى.' : invalidAmount === 'lawsuitAmount'
         ? 'أدخل قيمة مطالبة أكبر من صفر.'
         : 'أدخل مبلغًا بالأرقام، مثل ١٬٢٣٤٫٥٠.'}
     </p>
   )}
   <OfficeButton className="fee-estimate-submit" icon={ArrowLeft} type="submit">عرض تفصيل التقدير</OfficeButton>
 </form>}
 {result && <CustomCard className="fee-panel result-panel">
 <div className="fee-panel-head">
 <div>
 <h3>تقدير الرسوم</h3>
 <p><strong>بيانات الحساب</strong> · {basis}</p>
 <p>نسخة قواعد الحاسبة · ٢ مايو ٢٠٢٦. تاريخ السريان القانوني غير موثّق لهذه النسخة.</p>
 <p>{result.title}</p>
 </div>
 </div>

 <p className="office-total">إجمالي الرسوم التقديرية <strong>{formatCurrency(result.totalFees)} ج.م</strong></p>
 {result.summaries.length > 0 && (
 <div className="fee-summary-grid">
 {result.summaries.map(item => (
 <div key={`${item.label}-${item.value}`} className={`fee-summary-item ${item.tone ? `is-${item.tone}` : ''}`}>
 <span>{item.label}</span>
 <strong>{item.value}</strong>
 </div>
 ))}
 </div>
 )}

 <Table aria-label="نتيجة حساب الرسوم" classNames={tableClassNames} removeWrapper>
 <TableHeader>
 <TableColumn>البند</TableColumn>
 <TableColumn>القيمة</TableColumn>
 </TableHeader>
 <TableBody>{resultRows}</TableBody>
 </Table>

 {result.jurisdiction && <div className="fee-jurisdiction">{result.jurisdiction}</div>}

 {result.notes.length > 0 && (
 <div className="fee-notes">
 {result.notes.map(note => <p key={note}>{note}</p>)}
 </div>
 )}
 </CustomCard>}</div>
 <OfficeContext icon={Calculator} title="بيانات التقدير" rows={result
   ? [['العملة','جنيه مصري'],['نوع الرسم',result.title],['بيانات الحساب',basis]]
   : [['العملة','جنيه مصري'],['الخطوة التالية','تفصيل التقدير']]}/></div>
 </Container>
 </section>
 );
};

export default CourtFeesCalculator;
