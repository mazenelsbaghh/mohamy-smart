import { IoCloudUploadOutline, IoCheckmarkCircle, IoAlertCircleOutline } from'react-icons/io5';

type AutoSaveButtonProps = {
 isAutoSaving: boolean;
 autoSaveError: string | null;
 lastSavedAt: string | null;
 onManualSave: () => void;
 isSavingStep: boolean;
 compact?: boolean;
};

export const AutoSaveButton = ({
 isAutoSaving,
 autoSaveError,
 lastSavedAt,
 onManualSave,
 isSavingStep,
 compact = false,
}: AutoSaveButtonProps) => {
 const displayState = isAutoSaving || isSavingStep
   ? 'saving'
   : autoSaveError ? 'failed' : lastSavedAt ? 'saved' : 'default';

 const config = {
 default: {
 icon: <IoCloudUploadOutline className="text-base shrink-0" />,
 label:'حفظ',
 className:'app-text-subtle bg-white dark:bg-[var(--surface-color)] app-border-strong hover:border-[var(--main-color)]',
 },
 saving: {
 icon: (
 <svg className="animate-spin shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none">
 <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
 <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
 </svg>
 ),
 label:'جارٍ الحفظ…',
 className:'text-orange-800 dark:text-amber-300 bg-[var(--accent-soft)] border-[var(--accent-soft-strong)] cursor-default',
 },
 saved: {
 icon: <IoCheckmarkCircle className="text-base shrink-0" />,
 label:'تم الحفظ',
 className:'text-[var(--success-text)] bg-[var(--success-soft)] border-[var(--success-soft)] cursor-default',
 },
 failed: {
 icon: <IoAlertCircleOutline className="text-base text-[var(--danger-text)] shrink-0" />,
 label:'تعذّر الحفظ · أعد المحاولة',
 className:'text-[var(--danger-text)] bg-[var(--danger-soft)] border-[var(--danger-soft)] hover:bg-[var(--danger-soft)]',
 },
 }[displayState];

 const savedTime = displayState === 'saved' && lastSavedAt
 ? new Date(lastSavedAt).toLocaleTimeString('ar-EG', { hour:'2-digit', minute:'2-digit' })
 : null;

 if (compact && displayState === 'default') return null;

 return (
 <button
 type="button"
 onClick={onManualSave}
 disabled={displayState ==='saving' || displayState ==='saved'}
 title={savedTime ? `آخر حفظ ${savedTime}` : undefined}
 aria-label={config.label} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-[border-color] duration-200 select-none font-tajawal ${config.className}`}

 >
 {config.icon}
 <span aria-live="polite">{config.label}{savedTime && ` · ${savedTime}`}</span>
 </button>
 );
};
