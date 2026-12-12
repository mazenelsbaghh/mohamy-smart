import { Modal, ModalContent, ModalHeader, ModalBody } from"@heroui/react";
import { useLayoutEffect, useRef, type ReactNode } from"react";

type FormModalProps = {
 isOpen: boolean;
 /** Pass onClose for direct close handling */
 onClose?: () => void;
 /** Pass onOpenChange when using HeroUI's useDisclosure */
 onOpenChange?: (isOpen: boolean) => void;
 title: string;
 subtitle?: ReactNode;
 icon?: ReactNode;
 iconBg?: string;
 size?:"sm" |"md" |"lg" |"xl" |"2xl" |"3xl" |"4xl" | "full";
 appearance?: "office";
 isDismissable?: boolean;
 'aria-describedby'?: string;
 className?: string;
 backdropClassName?: string;
 children: ReactNode;
};

function revealFocusedField(body: HTMLElement) {
 const field = document.activeElement;
 if (!field?.matches('input, textarea, [contenteditable=true]') || !body.contains(field)) return;

 const top = body.getBoundingClientRect().top + body.clientTop;
 const endPadding = parseFloat(getComputedStyle(body).scrollPaddingBlockEnd) || 0;
 const bottom = top + body.clientHeight - endPadding;
 const bounds = field.getBoundingClientRect();
 if (bounds.top >= top && bounds.bottom <= bottom) return;

 const alignStart = bounds.top < top || bounds.height > bottom - top;
 body.scrollBy({ top: alignStart ? bounds.top - top : bounds.bottom - bottom, behavior: 'instant' });
}

/**
 * Standard brand-styled modal for all form dialogs.
 * - Cream header (#FBFAE8) with optional icon + title + subtitle
 * - Blurred backdrop, rounded-3xl, brand border accent
 * - Accepts onClose (direct) or onOpenChange (useDisclosure)
 */
const FormModal = ({
 isOpen,
 onClose,
 onOpenChange,
 title,
 subtitle,
 icon,
 iconBg ="var(--main-color)",
 size ="lg",
 appearance,
 isDismissable = true,
 'aria-describedby': descriptionId,
 className,
 backdropClassName,
 children,
}: FormModalProps) => {
 const modalRef = useRef<HTMLDivElement>(null);

 useLayoutEffect(() => {
   if (!isOpen) return;
   const viewport = window.visualViewport;
   const wrapper = modalRef.current?.closest<HTMLElement>('.office-modal-viewport');
   const body = modalRef.current?.querySelector<HTMLElement>('.office-modal-body');
   if (!viewport || !wrapper || !body) return;

   // The keyboard can pan the visual viewport independently of the page and its fixed wrapper.
   const syncViewportTop = () => {
     const top = viewport.scale === 1 ? Math.max(0, viewport.offsetTop) : 0;
     wrapper.style.setProperty('--office-viewport-top', `${top}px`);
   };

   const bodyResize = new ResizeObserver(() => {
     if (viewport.scale === 1 && viewport.height < window.innerHeight) revealFocusedField(body);
   });
   bodyResize.observe(body);
   syncViewportTop();
   viewport.addEventListener('resize', syncViewportTop);
   viewport.addEventListener('scroll', syncViewportTop);
   return () => {
     bodyResize.disconnect();
     viewport.removeEventListener('resize', syncViewportTop);
     viewport.removeEventListener('scroll', syncViewportTop);
     wrapper.style.removeProperty('--office-viewport-top');
   };
 }, [isOpen]);

 return (
 <Modal
 ref={modalRef}
 isOpen={isOpen}
 onClose={onClose}
 onOpenChange={onOpenChange}
 size={size}
 aria-describedby={descriptionId}
 isDismissable={isDismissable}
 isKeyboardDismissDisabled={!isDismissable}
 hideCloseButton={!isDismissable}
 scrollBehavior="inside"
 backdrop="blur"
 placement="center"
 classNames={{
 base: [
 "office-modal-frame",
 appearance === "office" ? "office-form-dialog" : "rounded-3xl overflow-hidden app-surface border app-border mx-4 my-4",
 className,
 ].filter(Boolean).join(" "),
 header:"p-0 border-b-0",
 body: appearance === "office" ? "p-0 office-modal-body" : "p-0 app-surface office-modal-body",
 closeButton:"office-modal-close",
 wrapper: "items-center office-modal-viewport",
 backdrop: backdropClassName,
 }}
 >
 <ModalContent>
 <ModalHeader dir="rtl">
 <div className="w-full app-surface-soft px-6 py-5 flex items-center gap-3 border-b app-border">
 {icon && (
 <span
 className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-white text-sm"
 style={{ backgroundColor: iconBg }}
 >
 {icon}
 </span>
 )}
 <div dir="rtl">
 <p className="text-[var(--title-color)] font-semibold text-base leading-tight">
 {title}
 </p>
 {subtitle && (
 <div className="app-text-muted text-xs mt-0.5">{subtitle}</div>
 )}
 </div>
 </div>
 </ModalHeader>
 <ModalBody>{children}</ModalBody>
 </ModalContent>
 </Modal>
 );
};

export default FormModal;
