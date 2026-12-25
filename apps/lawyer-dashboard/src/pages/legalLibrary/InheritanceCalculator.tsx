import { OfficeContext, OfficeHeader, OfficeSteps, OfficeButton } from '../../components/office/OfficeUI';
import { ArrowLeft, Calculator, Plus } from 'lucide-react';
import { Container } from'@mohamy/shared-ui';
import'./InheritanceCalculator.css';
import { useMemo, useRef, useState } from'react';
import { IoAdd, IoRemove, IoClose } from'react-icons/io5';

import usePageTitle from '../../hooks/usePageTitle';


import { Checkbox, Table, TableHeader, TableColumn, TableBody, TableRow, TableCell, Select, SelectItem } from'@heroui/react';
import { tableClassNames } from'@mohamy/shared-ui';
import type { EstateInput, HeirInput, InheritanceOptions } from'./engine/inheritanceTypes';
import { HeirType } from'./engine/inheritanceTypes';
import { HEIR_CATEGORIES, getHeirLabel } from'./engine/inheritanceData';
import { calculateInheritance } from'./engine/inheritanceEngine';
import { parseCalculatorAmount } from './calculatorAmount';

const formatCurrency = (value: number): string => {
 return value.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const InheritanceCalculator = () => {
 const [amounts, setAmounts] = useState({ totalValue: '', debts: '', bequests: '' });
 const estateForm = useRef<HTMLFormElement>(null);
 const [heirs, setHeirs] = useState<HeirInput[]>([]);
 const [options, setOptions] = useState<InheritanceOptions>({});
 const [selectedHeirType, setSelectedHeirType] = useState<HeirType>(HeirType.SON);
 usePageTitle('حاسبة المواريث');
 const [screen, setScreen] = useState(0);
 const [estateError, setEstateError] = useState<{ field: keyof EstateInput; message: string } | null>(null);
 const [heirError, setHeirError] = useState('');
 const parsedAmounts = useMemo(() => ({
   totalValue: parseCalculatorAmount(amounts.totalValue),
   debts: parseCalculatorAmount(amounts.debts),
   bequests: parseCalculatorAmount(amounts.bequests),
 }), [amounts]);
 const estate = useMemo<EstateInput>(() => ({
   totalValue: parsedAmounts.totalValue ?? 0,
   debts: parsedAmounts.debts ?? 0,
   bequests: parsedAmounts.bequests ?? 0,
 }), [parsedAmounts]);
 const netBeforeBequests = Math.max(0, estate.totalValue - estate.debts);
 const maxBequest = netBeforeBequests / 3;

 const result = useMemo(() => screen === 2 ? calculateInheritance(estate, heirs, options) : null, [screen, estate, heirs, options]);
 const hasHeir = (...types: HeirType[]) => heirs.some(heir => types.includes(heir.type));

 function changeScreen(next: number) {
   if (next > 0) {
     const invalidAmount = (['totalValue', 'debts', 'bequests'] as const).find(field => parsedAmounts[field] === null);
     if (invalidAmount) {
       showEstateError(invalidAmount, 'أدخل مبلغًا بالأرقام، مثل ١٬٢٣٤٫٥٠.');
       return;
     }
     if (estate.totalValue <= 0) {
       showEstateError('totalValue', 'أدخل قيمة التركة للمتابعة.');
       return;
     }
     if (estate.bequests > maxBequest) {
       showEstateError('bequests', `الحد الأقصى للوصية ${formatCurrency(maxBequest)} جنيه (ثلث صافي التركة).`);
       return;
     }
   }
   if (next === 2 && !heirs.length) {
     setScreen(1);
     setHeirError('أضف وارثًا واحدًا على الأقل لعرض النتيجة.');
     return;
   }
   setEstateError(null);
   setHeirError('');
   setScreen(next);
 }

 function showEstateError(field: keyof EstateInput, message: string) {
   setScreen(0);
   setEstateError({ field, message });
   const input = estateForm.current?.elements.namedItem(field);
   if (input instanceof HTMLInputElement) input.focus();
 }

 const amountProps = (field: keyof EstateInput) => ({
   name: field,
   inputMode: 'decimal' as const,
   value: amounts[field],
   'aria-invalid': estateError?.field === field,
   'aria-describedby': estateError?.field === field ? 'estate-amount-error' : undefined,
   onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
     const value = event.target.value;
     setAmounts(current => ({ ...current, [field]: value }));
     setEstateError(null);
   },
 });

 const addHeir = () => {
 const existing = heirs.find(h => h.type === selectedHeirType);
 const category = HEIR_CATEGORIES.find(c => c.type === selectedHeirType);

 if (existing) {
 if (category?.maxCount && existing.count >= category.maxCount) {
 setHeirError(`الحد الأقصى لـ ${getHeirLabel(selectedHeirType)} هو ${category.maxCount}`);
 return;
 }
 setHeirs(heirs.map(h => h.type === selectedHeirType ? { ...h, count: h.count + 1 } : h));
 } else {
 setHeirs([...heirs, { type: selectedHeirType, count: 1 }]);
 }
 setHeirError('');
 };

 const removeHeir = (type: HeirType) => {
 setHeirs(heirs.filter(h => h.type !== type));
 };

 const incrementHeir = (type: HeirType) => {
 const category = HEIR_CATEGORIES.find(c => c.type === type);
 const heir = heirs.find(h => h.type === type);
 if (heir && category?.maxCount && heir.count >= category.maxCount) return;
 setHeirs(heirs.map(h => h.type === type ? { ...h, count: h.count + 1 } : h));
 };

 const decrementHeir = (type: HeirType) => {
 const heir = heirs.find(h => h.type === type);
 if (!heir) return;
 if (heir.count <= 1) {
 removeHeir(type);
 } else {
 setHeirs(heirs.map(h => h.type === type ? { ...h, count: h.count - 1 } : h));
 }
 };

 const getShareTypeLabel = (type: string): string => {
 switch (type) {
 case'fard': return'فرض';
 case'fard_radd': return'فرض + رد';
 case"ta'sib": return'تعصيب';
 case'fard_tasib': return'فرض + تعصيب';
 case'rahim': return'إرث بالرحم';
 case'wasiyya_wajiba': return'وصية واجبة';
 default: return type;
 }
 };

 const getShareTypeBadgeClass = (type: string): string => {
 switch (type) {
 case'fard': return'share-type-fard';
 case'fard_radd': return'share-type-radd';
 case"ta'sib": return'share-type-tasib';
 case'fard_tasib': return'share-type-tasib';
 case'rahim': return'share-type-tasib';
 case'wasiyya_wajiba': return'share-type-wasiyya';
 default: return'';
 }
 };

 return (
 <section className="inheritance-calculator office-reference-frame">
 <Container>
 <OfficeHeader title="حاسبة المواريث" trail="أدوات المكتب" />

 <div className="office-split"><div className="office-panel inheritance-panel office-reference-fields office-reference-steps">
 <OfficeSteps labels={['بيانات التركة', 'إضافة الورثة', 'النتيجة']} active={screen} onChange={changeScreen}/>
 {screen === 0 && <form ref={estateForm} className="estate-card" onSubmit={event => { event.preventDefault(); changeScreen(1); }} noValidate>
   <h2>التركة والالتزامات</h2>
   <label className="office-field">قيمة التركة بالجنيه
     <input type="text" placeholder="أدخل المبلغ" {...amountProps('totalValue')}/>
   </label>
   <div className="estate-inputs">
     <label className="office-field">الديون بالجنيه
       <input type="text" placeholder="٠" {...amountProps('debts')}/>
     </label>
     <label className="office-field">الوصية بالجنيه
       <input type="text" placeholder="٠" {...amountProps('bequests')}/>
     </label>
   </div>
   {estateError && <p className="inheritance-error" id="estate-amount-error" role="alert">{estateError.message}</p>}
   <OfficeButton type="submit" icon={ArrowLeft} className="inheritance-next">متابعة إلى الورثة</OfficeButton>
 </form>}
 {screen === 1 && <section className="heir-card">
 <h2>الورثة</h2>
 <div className="add-heir-section">
 <Select
 label="اختر الوارث"
 labelPlacement="outside"
 placeholder="اختر الوارث..."
 selectedKeys={[selectedHeirType]}
 onSelectionChange={(keys) => {
 const val = Array.from(keys as Set<string>)[0];
 if (val) setSelectedHeirType(val as HeirType);
 }}
 className="w-full sm:w-auto min-w-[200px]"
 variant="bordered"
 >
 {HEIR_CATEGORIES.map(cat => (
 <SelectItem key={cat.type}>{cat.arabicLabel}</SelectItem>
 ))}
 </Select>
 <OfficeButton secondary onClick={addHeir} icon={Plus}>إضافة وارث</OfficeButton>
 </div>

 {heirs.length > 0 && (
 <div className="heir-list">
 {heirs.map(heir => (
 <div key={heir.type} className="heir-item">
 <span className="heir-label">{getHeirLabel(heir.type)}</span>
 <div className="heir-count-controls">
 <button className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors" aria-label="إنقاص" onClick={() => decrementHeir(heir.type)}><IoRemove size={16} /></button>
 <span>{heir.count}</span>
 <button className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors" aria-label="إضافة" onClick={() => incrementHeir(heir.type)}><IoAdd size={16} /></button>
 </div>
 <button className="remove-heir p-2 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-[var(--danger-text)] rounded-lg transition-colors" aria-label="حذف" onClick={() => removeHeir(heir.type)}><IoClose size={16} /></button>
 </div>
 ))}
 </div>
 )}

 {heirs.length > 0 && <div className="heir-facts">
 {hasHeir(HeirType.SON_OF_SON, HeirType.DAUGHTER_OF_SON) && <Checkbox isSelected={options.multipleSonBranches ?? false}
   onValueChange={multipleSonBranches => setOptions(current => ({ ...current, multipleSonBranches }))}>
   أولاد الابن من أكثر من ابن متوفى
 </Checkbox>}
 {hasHeir(HeirType.SON_OF_DAUGHTER, HeirType.DAUGHTER_OF_DAUGHTER) && <Checkbox isSelected={options.multipleDaughterBranches ?? false}
   onValueChange={multipleDaughterBranches => setOptions(current => ({ ...current, multipleDaughterBranches }))}>
   أولاد البنت من أكثر من بنت متوفاة
 </Checkbox>}
 <Checkbox isSelected={options.hasDistantKindred ?? false}
   onValueChange={hasDistantKindred => setOptions(current => ({ ...current, hasDistantKindred }))}>
   يوجد أقارب آخرون من ذوي الأرحام، مثل العمة أو الخال أو أولاد الأخت
 </Checkbox>
 </div>}

 {heirError && <p className="inheritance-error" role="alert">{heirError}</p>}
 <OfficeButton className="inheritance-next" icon={ArrowLeft} onClick={() => changeScreen(2)}>عرض النتيجة</OfficeButton></section>}
 {screen === 2 && <section className="results-card">
 <h2>نتيجة توزيع التركة</h2>
 <p className="inheritance-notice" role="note">النتيجة استرشادية ويجب أن يراجعها متخصص قبل الاعتماد عليها. الحساب وفق قانون المواريث ٧٧ لسنة ١٩٤٣ وأحكام الوصية الواجبة في القانون ٧١ لسنة ١٩٤٦، ولا يشمل موانع الإرث أو الحمل أو المفقود أو الأحفاد الأبعد من الدرجة الأولى.</p>

 {result?.status === 'needs_review' ? (
 <div className="warnings-list" role="alert">
 <p><strong>تحتاج مراجعة متخصص</strong></p>
 {result.reviewReasons.map(reason => <p key={reason}>{reason}</p>)}
 </div>
 ) : !result || result.shares.length === 0 ? (
 <div className="empty-results">
 {heirs.length === 0
 ?'أضف الورثة لحساب الأنصبة'
 : estate.totalValue <= 0
 ?'أدخل قيمة التركة لحساب الأنصبة'
 :'لا يوجد ورثة مستحقون'
 }
 </div>
 ) : (
 <>
 <div className="office-table-scroll"><Table aria-label="نتيجة توزيع التركة" className="results-table" classNames={tableClassNames} removeWrapper>
 <TableHeader>
 <TableColumn>الوارث</TableColumn>
 <TableColumn>العدد</TableColumn>
 <TableColumn>نوع السهم</TableColumn>
 <TableColumn>النصيب</TableColumn>
 <TableColumn>للفرد</TableColumn>
 <TableColumn>النسبة</TableColumn>
 <TableColumn>السند الشرعي</TableColumn>
 </TableHeader>
 <TableBody items={Array.isArray(result.shares) ? result.shares : []}>
 {(share) => (
 <TableRow key={`${share.heirType}-${share.count}`}>
 <TableCell>{getHeirLabel(share.heirType)}</TableCell>
 <TableCell>{share.count}</TableCell>
 <TableCell>
 <span className={`share-type-badge ${getShareTypeBadgeClass(share.shareType)}`}>
 {getShareTypeLabel(share.shareType)}
 </span>
 {share.fraction && <span className="me-1 text-xs opacity-60">({share.fraction})</span>}
 </TableCell>
 <TableCell>{formatCurrency(share.totalAmount)} ج.م</TableCell>
 <TableCell>{formatCurrency(share.perPersonAmount)} ج.م</TableCell>
 <TableCell>{share.percentage.toFixed(2)}%</TableCell>
 <TableCell className="text-xs opacity-70">{share.legalBasis}</TableCell>
 </TableRow>
 )}
 </TableBody>
 </Table></div>

 <div className="results-summary">
 <div className="summary-item">
 <span className="summary-label">إجمالي التركة</span>
 <span className="summary-value">{formatCurrency(estate.totalValue)} ج.م</span>
 </div>
 {estate.debts > 0 && (
 <div className="summary-item">
 <span className="summary-label">الديون</span>
 <span className="summary-value" style={{ color:'var(--danger-text)' }}>-{formatCurrency(estate.debts)} ج.م</span>
 </div>
 )}
 <div className="summary-item">
 <span className="summary-label">الموزّع</span>
 <span className="summary-value">{formatCurrency(result.totalDistributed)} ج.م</span>
 </div>
 {result.bequestAmount > 0 && (
 <div className="summary-item">
 <span className="summary-label">الوصية</span>
 <span className="summary-value">{formatCurrency(result.bequestAmount)} ج.م</span>
 </div>
 )}
 {result.remainingEstate > 0 && (
 <div className="summary-item">
 <span className="summary-label">المتبقي</span>
 <span className="summary-value">{formatCurrency(result.remainingEstate)} ج.م</span>
 {result.remainderReason && <span className="summary-label">{result.remainderReason}</span>}
 </div>
 )}
 {result.isOversubscribed && result.awlRate && (
 <div className="summary-item">
 <span className="summary-label">نسبة العول</span>
 <span className="summary-value">{(result.awlRate * 100).toFixed(2)}%</span>
 </div>
 )}
 </div>

 {result.warnings.length > 0 && (
 <div className="warnings-list">
 {result.warnings.map((w, i) => <p key={i}>⚠ {w}</p>)}
 </div>
 )}
 </>
 )}
 </section>}</div>
 <OfficeContext icon={Calculator} title="بيانات المسألة" rows={screen === 0
   ? [['العملة', 'جنيه مصري'], ['الخطوة التالية', 'إضافة الورثة']]
   : [['العملة', 'جنيه مصري'], ['قيمة التركة', formatCurrency(estate.totalValue)], ['صافي التركة بعد الديون والوصية', formatCurrency(Math.max(0, netBeforeBequests - estate.bequests))], ['الورثة المسجّلون',
     heirs.reduce((count, heir) => count + heir.count, 0).toLocaleString('ar-EG')]]}/>
 </div>
 </Container>
 </section>
 );
};

export default InheritanceCalculator;
