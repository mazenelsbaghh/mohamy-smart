import { OfficeButton } from '../office/OfficeUI';
import type { ReactNode } from'react';
import type { IconType } from'react-icons';
import { CustomCard } from'@mohamy/shared-ui';
import './AnalysisStageLayout.css';

type AnalysisStageLayoutProps = {
 title: string;
 actions?: ReactNode;
 children: ReactNode;
 sidebar: ReactNode;
 factsReview?:boolean;
};

type AnalysisStageSectionCardProps = {
 label: string;
 children: ReactNode;
 className?: string;
};

type AnalysisStageSidebarCardProps = {
 label: string;
 value: ReactNode;
 description?: string;
 tone?:'accent' |'success' |'danger';
 icon?: ReactNode;
 valueClassName?: string;
};

type AnalysisStageActionButtonProps = {
 label: string;
 icon: IconType;
 onClick: () => void;
 disabled?: boolean;
 variant?:'primary' |'secondary';
 iconClassName?: string;
 isBusy?: boolean;
 title?: string;
};

type AnalysisStageDocumentCardProps = {
 label: string;
 badge: string;
 badgeTone?:'accent' |'success';
 children: ReactNode;
};

type AnalysisStageBannerProps = {
 label: string;
 children: ReactNode;
 tone?:'accent' |'success' |'danger';
 icon?: ReactNode;
};

type AnalysisStageNumberedListProps = {
 items: string[];
 emptyText?: string;
};

const toneClasses = {
 accent: {
 icon:'text-[var(--main-color)]',
 badge:'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border-orange-100 dark:border-orange-800/50',
 banner:'bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800/50',
 bannerLabel:'text-orange-700 dark:text-orange-400',
 bannerText:'text-orange-800 dark:text-orange-200',
 },
 success: {
 icon:'text-[var(--success-color)] dark:text-green-400',
 badge:'bg-[var(--success-soft)] dark:bg-green-950/40 text-[var(--success-text)] border-green-100 dark:border-green-800/50',
 banner:'bg-[var(--success-soft)] dark:bg-green-950/30 border-[var(--success-soft)] dark:border-green-800/50',
 bannerLabel:'text-[var(--success-text)]',
 bannerText:'text-green-800 dark:text-green-200',
 },
 danger: {
 icon:'text-[var(--danger-text)]',
 badge:'bg-[var(--danger-soft)] dark:bg-red-950/40 text-[var(--danger-text)] dark:text-red-300 border-red-100 dark:border-red-800/50',
 banner:'bg-[var(--danger-soft)] dark:bg-red-950/30 border-[var(--danger-soft)] dark:border-red-800/50',
 bannerLabel:'text-[var(--danger-text)]',
 bannerText:'text-red-800 dark:text-red-200',
 },
};

export const AnalysisStageLayout = ({
 title,
 actions,
 children,
 sidebar,
 factsReview,
}: AnalysisStageLayoutProps) => (
 <section className={factsReview ? 'office-analysis-stage office-facts-layout' : 'office-analysis-stage'}>
  <div className="office-analysis-stage-columns">
   <div className="office-panel office-analysis-stage-content">
    <header className="office-panel-head">
     <h2>{title}</h2>
     {actions}
    </header>
    {children}
   </div>
   {sidebar && <section className="office-analysis-stage-summary" aria-label="ملخص المرحلة وإجراءاتها">{sidebar}</section>}
  </div>
 </section>
);

export const AnalysisStageSectionCard = ({
 label,
 children,
 className ='',
}: AnalysisStageSectionCardProps) => (
 <section className={`office-panel office-analysis-stage-section ${className}`.trim()}>
 <h3>{label}</h3>
 {children}
 </section>
);

export function AnalysisStageDataList({ rows }: { rows: readonly (readonly [string, string | number | undefined])[] }) {
 return <dl className="office-data-pair office-analysis-stage-data">
   {rows.map(([label, value]) => {
     const text = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
     return <div key={label}>
       <dt>{label}</dt>
       <dd>{text || '—'}</dd>
     </div>;
   })}
 </dl>;
}

export function AnalysisStageTextEditor({ label, value, recovery, readOnly, saveFailed, onChange, retrySave }: {
 label: string;
 value: string;
 recovery?:string|null;
 readOnly: boolean;
 saveFailed: boolean;
 onChange: (text: string) => void;
 retrySave: () => void;
}) {
 return <AnalysisStageSectionCard label={label} className="office-reference-fields office-analysis-editor">
   <div className="office-field">
     <textarea aria-label={label} value={value} readOnly={readOnly} rows={6}
       onChange={event => onChange(event.target.value)} />
   </div>
   {!readOnly && recovery != null && <div className="office-analysis-editor-save">
     <p>تعديل غير محفوظ من التبويب ده</p>
     <p className="whitespace-pre-wrap">{recovery}</p>
     <OfficeButton secondary onClick={()=>onChange(recovery)}>استرجاع التعديل وحفظه</OfficeButton>
   </div>}
   {!readOnly && saveFailed && <div className="office-analysis-editor-save">
     <p role="alert">تعذّر حفظ التعديل. النص لسه موجود.</p>
     <OfficeButton secondary onClick={retrySave}>إعادة محاولة الحفظ</OfficeButton>
   </div>}
 </AnalysisStageSectionCard>;
}

export const AnalysisStageSidebarCard = ({
 label,
 value,
 description,
 tone ='accent',
 icon,
 valueClassName ='',
}: AnalysisStageSidebarCardProps) => (
 <section className="office-context office-analysis-stage-metric" data-tone={tone}>
  {icon && <div className="context-icon" aria-hidden="true">{icon}</div>}
  <h3>{label}</h3>
  <strong className={valueClassName}>{typeof value === 'number' ? value.toLocaleString('ar-EG') : value ?? '—'}</strong>
  {description && <p>{description}</p>}
 </section>
);

export const AnalysisStageActionButton = ({
 label,
 icon: Icon,
 onClick,
 disabled = false,
 variant ='primary',
 iconClassName ='',
 isBusy = false,
 title,
}: AnalysisStageActionButtonProps) => {
 return (
   <OfficeButton secondary={variant === 'secondary'} onClick={onClick} disabled={disabled}
     aria-busy={isBusy || undefined} title={title} className="office-stage-action">
     <Icon aria-hidden className={iconClassName}/>
     {label}
   </OfficeButton>
 );
};

export const AnalysisStageDocumentCard = ({
 label,
 badge,
 badgeTone ='accent',
 children,
}: AnalysisStageDocumentCardProps) => {
 const palette = toneClasses[badgeTone];

 return (
 <CustomCard className="border app-border dark:app-border-strong shadow-sm p-8">
 <div className="flex items-center justify-between mb-6 pb-4 border-b app-border dark:app-border-strong">
 <span className="text-xs font-bold app-text-subtle dark:app-text-subtle tracking-wider">{label}</span>
 <span className={`inline-flex items-center gap-1.5 text-xs font-bold border px-3 py-1 rounded-full ${palette.badge}`}>
 <span className={`w-1.5 h-1.5 rounded-full ${badgeTone ==='success' ?'bg-[var(--success-color)]' :'bg-[var(--main-color)]'}`} />
 {badge}
 </span>
 </div>
 {children}
 </CustomCard>
 );
};

export const AnalysisStageBanner = ({
 label,
 children,
 tone ='accent',
 icon,
}: AnalysisStageBannerProps) => {
 const palette = toneClasses[tone];

 return (
 <div className={`rounded-[22px] px-5 py-4 flex items-start gap-3 border ${palette.banner}`}>
 {icon ? <span className={`text-2xl mt-0.5 ${palette.icon}`}>{icon}</span> : null}
 <div>
 <span className={`block text-xs font-bold mb-1 tracking-wider ${palette.bannerLabel}`}>{label}</span>
 <div className={`text-sm font-medium ${palette.bannerText}`}>{children}</div>
 </div>
 </div>
 );
};

export const AnalysisStageListItem = ({ index, children }: { index: number | string, children: ReactNode }) => (
 <li className="office-analysis-stage-item">
 <span>{typeof index === 'number' ? index.toLocaleString('ar-EG') : index}</span>
 <div>
 {children}
 </div>
 </li>
);

export const AnalysisStageNumberedList = ({
 items,
 emptyText ='لا توجد بيانات متاحة',
}: AnalysisStageNumberedListProps) => {
 if (!items.length) {
 return <p className="text-sm app-text-subtle dark:app-text-subtle">{emptyText}</p>;
 }

 return (
 <ul className="office-stage-list">
 {items.map((item, idx) => (
 <AnalysisStageListItem key={`${idx}`} index={idx + 1}>
 {item}
 </AnalysisStageListItem>
 ))}
 </ul>
 );
};
