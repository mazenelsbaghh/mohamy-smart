import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { OfficeButton, OfficeHeader, OfficeHomeTrail, OfficeSearch } from '../../components/office/OfficeUI';
import { Copy, FilePenLine, ListChecks, MessagesSquare, Paperclip, Scale, Send, UserRound } from 'lucide-react';
import usePageTitle from '../../hooks/usePageTitle';
import { Container } from'@mohamy/shared-ui';
import'./Chat.css';
import { Fragment, useState, useRef, useEffect, useMemo, type KeyboardEvent } from'react';




import { LuChevronDown, LuWandSparkles } from'react-icons/lu';

import { chatFormSchema, type chatFormType } from'../../validations/chatFormSchema';
import { useForm, type SubmitHandler } from'react-hook-form';
import { zodResolver } from'@hookform/resolvers/zod';

import { motion, AnimatePresence } from'framer-motion';
import api from'../../APIs/api';
import { API_ROUTES } from'../../APIs/routes';
import { axiosErrorHandler } from'@mohamy/shared-api';
import { useDebouncedSearch } from '../../hooks/useDebouncedSearch';
import { useAppSelector } from '../../hooks/reduxHooks';
import { nanoid } from '@reduxjs/toolkit';
import { useStore } from 'react-redux';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import type { RootState } from '../../redux/store';
import { chatAnswered, chatHistory, conversationTitle, keepLateAnswer, readConversation, readPastConversations, saveConversation, savePastConversations, withAnswer, type ChatConversation, type ChatMessage } from './chatConversation';
import { readChatDraft, saveChatDraft, type ChatAttachment } from './chatDraft';

import type { TInternalRegulation } from'../../types/types';
import { SourceList } from '../../components/office/SourceList';
import { OfficeLibraryTrail } from '../../components/office/OfficeUI';
import { useLocation, useNavigate } from 'react-router-dom';

const starters = [
 { icon: ListChecks, title: 'ترتيب الوقائع', text: 'رتّب الوقائع التالية زمنيًا وحدّد المعلومات الناقصة قبل صياغة المذكرة.\n' },
 { icon: FilePenLine, title: 'مراجعة بند', text: 'راجع البند التالي وحدّد أوجه الغموض واقترح صياغة أوضح.\n' },
 { icon: MessagesSquare, title: 'تجهيز أسئلة للموكل', text: 'ما الأسئلة التي أحتاج إلى طرحها على الموكل بخصوص هذه الوقائع؟\n' },
];

const libraryStarters = [
 { icon: Scale, title: 'مدة وميعاد', text: 'ما ميعاد استئناف الحكم المدني، ومن متى يبدأ؟' },
 { icon: ListChecks, title: 'شروط دعوى', text: 'ما شروط دعوى التعويض عن المسؤولية التقصيرية؟' },
 { icon: MessagesSquare, title: 'حكم في مسألة', text: 'ماذا قررت محكمة النقض في الفسخ لعدم سداد باقي الثمن؟' },
];

type ChatSection = {
 reasoning: string | null;
 response: string;
};

type RegulationLookup = {
 query: string;
 status: 'pending' | 'succeeded' | 'failed';
 options: TInternalRegulation[];
};

const REASONING_SECTION_PATTERN = /(التحليل القانوني|التحليل|التسبيب|أسباب الرد|خطوات التحليل|منهج الإجابة|reasoning|analysis)\s*[:：-]/i;

const sanitizeDisplayContent = (content: string) => {
 return content
 .replace(/\*\*/g,'')
 .replace(/__/g,'')
 .replace(/`/g,'')
 .replace(/^#{1,6}\s*/gm,'')
 .trim();
};

const parseAssistantContent = (content: string): ChatSection => {
 const normalized = sanitizeDisplayContent(content);
 if (!normalized) {
 return { reasoning: null, response:'' };
 }

 const match = normalized.match(REASONING_SECTION_PATTERN);
 if (!match || match.index === undefined) {
 return { reasoning: null, response: normalized };
 }

 const afterHeading = match.index + match[0].length;
 const remaining = normalized.slice(afterHeading).trim();
 const sections = remaining.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);

 if (sections.length < 2) {
 return { reasoning: null, response: normalized };
 }

 const reasoning = sections.shift() ?? null;
 const response = sections.join('\n\n').trim();

 if (!reasoning || !response) {
 return { reasoning: null, response: normalized };
 }

 return { reasoning, response };
};

const openSource = (id: string) => {
 const source = document.getElementById(id);
 if (!(source instanceof HTMLDetailsElement)) return;
 source.open = true;
 source.scrollIntoView({ block: 'nearest' });
 source.querySelector('summary')?.focus({ preventScroll: true });
};

const renderParagraphs = (content: string, cite?: { name: string; count: number }) => {
 return content
 .split(/\n{2,}/)
 .map((paragraph) => paragraph.trim())
 .filter(Boolean)
 .map((paragraph, index) => <p key={`${paragraph.slice(0, 24)}-${index}`}>{!cite ? paragraph
 : paragraph.split(/\[(\d{1,2})\]/).map((part, place) => place % 2 === 0 ? part
 : Number(part) > cite.count ? null
 : <button key={place} type="button" className="chat-cite" aria-label={`المصدر ${part}`} onClick={() => openSource(`${cite.name}-${part}`)}>{Number(part).toLocaleString('ar-EG')}</button>)}</p>);
};

const ChatMessageBubble = ({
 message,
 index,
}: {
 message: ChatMessage;
 index: number;
}) => {
 const [isReasoningOpen, setIsReasoningOpen] = useState(false);
 const isAssistant = message.role === 'assistant';
 const { reasoning, response } = isAssistant ? parseAssistantContent(message.content) : { reasoning: null, response: message.content };
 const [copyState, setCopyState] = useState('');
 const copyAnswer = async () => {
   try {
     await navigator.clipboard.writeText([response || message.content,
       ...(message.sources ?? []).map((source, place) => `[${place + 1}] ${source.label}`)].join('\n'));
     setCopyState('تم النسخ');
   } catch { setCopyState('تعذّر النسخ، حدّد النص وانسخه يدويًا'); }
 };

 return (
 <motion.li
 className={`chat-message ${message.role}`}
 key={`${message.role}-${index}`}
 initial={{ opacity: 0, y: 20 }}
 animate={{ opacity: 1, y: 0 }}
 exit={{ opacity: 0, y: -20 }}
 transition={{ duration: 0.28 }}
 >
 <span className="chat-speaker" aria-hidden>{isAssistant ? <Scale size={21}/> : <UserRound size={19}/>}</span>
 <div className="chat-bubble-stack">
 {reasoning ? (
 <div className={`chat-reasoning ${isReasoningOpen ?'open' :''}`}>
 <button
 aria-label="عرض التفكير" aria-expanded={isReasoningOpen} className="chat-reasoning-trigger"
 type="button"
 onClick={() => setIsReasoningOpen((prev) => !prev)}
 >
 <span className="chat-reasoning-label">
 <LuWandSparkles />
 طريقة التحليل
 </span>
 <LuChevronDown className="chat-reasoning-chevron" />
 </button>
 <AnimatePresence initial={false}>
 {isReasoningOpen ? (
 <motion.div
 className="chat-reasoning-content"
 initial={{ height: 0, opacity: 0 }}
 animate={{ height:'auto', opacity: 1 }}
 exit={{ height: 0, opacity: 0 }}
 transition={{ duration: 0.22 }}
 >
 <div>{renderParagraphs(reasoning)}</div>
 </motion.div>
 ) : null}
 </AnimatePresence>
 </div>
 ) : null}
 <div className="chat-bubble">
 {renderParagraphs(response || message.content, message.sources?.length ? { name: `source-${message.id}`, count: message.sources.length } : undefined)}
 </div>
 {!!message.unverified?.length && <p className="chat-unverified" role="note">إحالات لم نجدها في المكتبة، راجعها قبل استعمالها: {message.unverified.join('، ')}.</p>}
 {!!message.sources?.length && <section className="chat-sources" aria-label="مصادر الرد">
   <h3>المصادر من المكتبة</h3>
   <SourceList sources={message.sources} name={`source-${message.id}`} />
 </section>}
 {isAssistant && <div className="chat-copy">
   <button type="button" className="office-link" onClick={copyAnswer}><Copy size={16} aria-hidden/>نسخ الرد</button>
   <span role="status">{copyState}</span>
 </div>}
 </div>
 </motion.li>
 );
};

const ChatWorkspace = ({ lawyerId, library = false }: { lawyerId?: string; library?: boolean }) => {
 const title = library ? 'اسأل المكتبة' : 'المحادثة الذكية';
 usePageTitle(title);
 // Questions to the library keep their own conversations.
 const userId = lawyerId && library ? lawyerId + ':library' : lawyerId;
 const [initialDraft] = useState(() => readChatDraft(userId));
 const [regulationLookup, setRegulationLookup] = useState<RegulationLookup | null>(null);

 const [conversation, setConversation] = useState<ChatConversation>(() => readConversation(userId));
 const { conversationId, messages } = conversation;
 const setMessages = (update: (messages: ChatMessage[]) => ChatMessage[]) =>
   setConversation(current => ({ ...current, messages: update(current.messages) }));
 const [past, setPast] = useState(() => readPastConversations(userId));
 const [clearingPast, setClearingPast] = useState(false);
 const store = useStore<RootState>();
 const mounted = useRef(false);
 const [isLoading, setIsLoading] = useState(false)
 const [selectedRegulation, setSelectedRegulation] = useState<ChatAttachment | null>(initialDraft.regulation);
 const [pickerOpen, setPickerOpen] = useState(false);
 const [pickerSearch, setPickerSearch] = useState('');
 const [dismissedMention, setDismissedMention] = useState('');
 const [lookupRetry, setLookupRetry] = useState(0);
 const messageHistoryRef = useRef<HTMLDivElement>(null);
 const questionRef = useRef<HTMLTextAreaElement>(null);
 const pickerSearchRef = useRef<HTMLDivElement>(null);
 const pickerOptionsRef = useRef<HTMLDivElement>(null);
 const sending = useRef(false);

 const { register, handleSubmit, formState: { errors }, reset, watch, setValue } = useForm<chatFormType>({
 mode:'onChange',
 resolver: zodResolver(chatFormSchema),
 defaultValues: { message: initialDraft.message },
 })
 const questionField = register('message');
 const messageValue = watch('message') ??'';
 const draftFailureIndex = messages.findIndex(item => item.failed?.question === messageValue &&
   item.failed.regulation?.id === selectedRegulation?.id);
 const draftFailure = messages[draftFailureIndex]?.failed;
 const hasHistory = messages.length > (draftFailure ? 1 : 0);
 useEffect(() => {
   if (userId) saveChatDraft(userId, messageValue, selectedRegulation);
 }, [userId, messageValue, selectedRegulation]);

 useEffect(() => { saveConversation(userId, conversation); }, [conversation, userId]);
 useEffect(() => {
   mounted.current = true;
   const showLateAnswer = () => {
     setConversation(readConversation(userId));
     setPast(readPastConversations(userId));
   };
   window.addEventListener(chatAnswered, showLateAnswer);
   return () => {
     mounted.current = false;
     window.removeEventListener(chatAnswered, showLateAnswer);
   };
 }, [userId]);

 const mentionMatch = useMemo(() => {
 if (library || selectedRegulation || dismissedMention === messageValue) return null;
 const token = messageValue.match(/(?:^|\s)@([^\s@]{0,55})$/u)?.[1];
 if (token === undefined) return null;
 const atIndex = messageValue.length - token.length - 1;
 return { atIndex, query: token.toLowerCase(), rawLength: token.length };
 }, [dismissedMention, library, messageValue, selectedRegulation]);
 const showRegulationMentions = pickerOpen || mentionMatch !== null;
 const searchTerm = (pickerOpen ? pickerSearch : mentionMatch?.query ?? '').trim();
 const query = useDebouncedSearch(searchTerm);
 const currentLookup = query === searchTerm && regulationLookup?.query === searchTerm ? regulationLookup : null;
 useEffect(() => {
   if (!showRegulationMentions || searchTerm !== query) return;
   const controller = new AbortController();
   setRegulationLookup({ query, status: 'pending', options: [] });
   api.get(API_ROUTES.GET_INTERNAL_REGULATIONS, { params: { search: query, pageNumber: 1, pageSize: 8, includeArchived: false }, signal: controller.signal })
     .then(({ data }) => {
       if (!controller.signal.aborted) setRegulationLookup({ query, status: 'succeeded', options: data.data.data });
     })
     .catch(() => {
       if (!controller.signal.aborted) setRegulationLookup({ query, status: 'failed', options: [] });
     });
   return () => controller.abort();
 }, [lookupRetry, query, searchTerm, showRegulationMentions]);
 useEffect(() => {
   if (pickerOpen) pickerSearchRef.current?.querySelector('input')?.focus();
 }, [pickerOpen]);

 useEffect(() => {
 const history = messageHistoryRef.current;
 if (messages.length && history) history.scrollTop = history.scrollHeight;
 }, [messages])

 const closeRegulationPicker = () => {
   setPickerOpen(false);
   setDismissedMention(messageValue);
   questionRef.current?.focus();
 };

 const handleRegulationKeys = (event: KeyboardEvent<HTMLFormElement>) => {
   if (event.nativeEvent.isComposing || !showRegulationMentions) return;
   if (event.key === 'Escape') {
     event.preventDefault();
     closeRegulationPicker();
     return;
   }
   if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;

   const input = pickerOpen ? pickerSearchRef.current?.querySelector('input') : questionRef.current;
   const options = Array.from(pickerOptionsRef.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? []);
   const index = options.findIndex(option => option === event.target);
   let destination: HTMLElement | null | undefined;
   if (event.key === 'ArrowDown' && (event.target === input || index >= 0)) {
     destination = options[Math.min(index + 1, options.length - 1)];
   } else if (index >= 0) {
     if (event.key === 'ArrowUp') destination = options[index - 1] ?? input;
     if (event.key === 'Home') destination = options[0];
     if (event.key === 'End') destination = options.at(-1);
   }
   if (!destination) return;
   event.preventDefault();
   destination.focus();
 };

 const selectRegulationMention = (regulation: TInternalRegulation) => {
 if (mentionMatch) {
   setValue('message', messageValue.slice(0, mentionMatch.atIndex).trimEnd(), { shouldDirty: true, shouldValidate: true });
 }
 setPickerOpen(false);
 setSelectedRegulation(regulation);
 questionRef.current?.focus();
 };

 const removeSelectedRegulation = () => {
 setSelectedRegulation(null);
 questionRef.current?.focus();
 };

 const sendQuestion = async (userMessage: string, regulation: ChatAttachment | null, retryIndex?: number) => {
 if (sending.current) return;
 sending.current = true;
 setPickerOpen(false);

 const displayedUserMessage = regulation ? `@${regulation.title}\n${userMessage}` : userMessage;
 const internalRegulationIds = regulation ? [regulation.id] : [];
 const index = retryIndex ?? messages.length;
 const sent: ChatMessage = { id: nanoid(), role: 'user', content: displayedUserMessage };
 const history = chatHistory(messages.slice(0, index));
 const matchesComposer = messageValue === userMessage && selectedRegulation?.id === regulation?.id;
 setMessages(prev => retryIndex === undefined ? [...prev, { ...sent, pending: { question: userMessage, regulation } }]
   : prev.map((item, i) => i === index ? { ...sent, pending: { question: userMessage, regulation } } : item));
 setIsLoading(true);

 try {
 const response = await api.post(API_ROUTES.SEND_CHAT_MESSAGE, {
 message: userMessage,
 conversationId: conversationId,
 internalRegulationIds,
 ...(history.length && { history }),
 ...(library && { fromLibrary: true }),
 });

 const result = response.data?.data;
 const answer = result?.messages?.filter((m: { role: string }) => m.role === 'assistant').at(-1);
 if (!answer?.content || result.availabilityState === 'error') throw new Error('تعذّرت معالجة الرسالة');
 const reply: ChatMessage = { id: nanoid(), role: 'assistant', content: answer.content,
   ...(answer.sources?.length && { sources: answer.sources }), ...(answer.unverified?.length && { unverified: answer.unverified }) };
 if (!mounted.current) {
   // The lawyer already paid for this answer, so keep it unless this account signed out.
   if (userId && store.getState().auth.user?.userId === lawyerId) {
     keepLateAnswer(userId, sent.id, reply, result.conversationId);
     window.dispatchEvent(new Event(chatAnswered));
   }
   return;
 }
 setConversation(current => withAnswer(current, sent.id, reply, result.conversationId));
 if (matchesComposer) { reset({ message: '' }); setSelectedRegulation(null); }
 } catch (error) {
 const failed = { question: userMessage, regulation, message: axiosErrorHandler(error) || 'تعذّر إرسال السؤال.' };
 setMessages(prev => prev.map(item => item.id === sent.id ? { ...sent, failed } : item));
 } finally {
 sending.current = false;
 setIsLoading(false);
 }
 }

 const sendRef = useRef(sendQuestion);
 useEffect(() => { sendRef.current = sendQuestion; });

 // The conversation on screen joins the earlier ones, so nothing is lost when another one opens.
 const openConversation = (next: ChatConversation) => {
   setPast(savePastConversations(userId, [conversation, ...past.filter(item => item !== next)]));
   setConversation(next);
   questionRef.current?.focus();
 };

 // A question typed on the library page is asked as soon as this page opens, once.
 const navigate = useNavigate();
 const asked = (useLocation().state as { ask?: string } | null)?.ask;
 useEffect(() => {
   if (!library || !asked) return;
   navigate('.', { replace: true, state: null });
   void sendRef.current(asked, null);
 }, [asked, library, navigate]);

 const onSubmit: SubmitHandler<chatFormType> = data =>
   sendQuestion(data.message, selectedRegulation, draftFailure ? draftFailureIndex : undefined);

 return (
 <section className="chat office-reference-frame">
 <Container>
 {library && <OfficeLibraryTrail />}
 <OfficeHeader title={library ? title : 'المحادثة القانونية'} trail={!library && <OfficeHomeTrail page="المساعد القانوني"/>}
   action={messages.length > 0 && <OfficeButton secondary icon={MessagesSquare} disabled={isLoading}
     onClick={() => openConversation({ conversationId: null, messages: [] })}>محادثة جديدة</OfficeButton>}/>
 <div className="chat-desk" data-active={hasHistory}>
 {!hasHistory && <div className="chat-welcome">
   <Scale size={42} strokeWidth={1.4} aria-hidden/>
   <div><h2>{library ? 'اسأل عن أي مسألة قانونية' : 'بماذا أساعدك اليوم؟'}</h2>
   <p>{library ? 'الجواب من نصوص القوانين والأحكام في المكتبة، ومعه مصادره.' : 'اكتب سؤالك أو اختر بداية جاهزة وعدّلها قبل الإرسال.'}</p></div>
 </div>}
 <div className="chat-container office-panel">
 <div className="chat-body" ref={messageHistoryRef}>
 {hasHistory && (
 <ul className="chat-messages" aria-label="الرسائل" aria-live="polite">
 <AnimatePresence>
 {messages.map((message, idx) => idx === draftFailureIndex ? null : (
 <Fragment key={idx}>
 <ChatMessageBubble message={message} index={idx} />
 {message.failed && <li className="chat-failure" role="alert">{message.failed.message} <button type="button" className="office-link" disabled={isLoading} onClick={() => message.failed && sendQuestion(message.failed.question, message.failed.regulation, idx)}>إعادة إرسال السؤال</button></li>}
 </Fragment>
 ))}
 </AnimatePresence>
 {isLoading && (
 <li className='chat-message assistant loading'>
 <span className="chat-speaker"><Scale size={20} aria-hidden/></span>
 <OfficePlaceholder variant="line" label={library ? 'جارٍ البحث في القوانين والأحكام…' : 'جارٍ تجهيز الرد…'} />
 </li>
 )}
 </ul>
 )}
 </div>
 <form className="chat-footer"
 onSubmit={handleSubmit(onSubmit)}
 onKeyDown={handleRegulationKeys}
 >
 <div className="chat-composer-main">
 <textarea
 className="chat-question"
 aria-label="اكتب سؤالك القانوني" placeholder={hasHistory ? 'اكتب سؤال متابعة…' : library ? 'اسأل عن مادة أو حكم أو مسألة قانونية…' : 'اكتب سؤالك القانوني هنا…'}
 onKeyDown={event => {
   if (!event.nativeEvent.isComposing && event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !showRegulationMentions) {
     event.preventDefault();
     if (messageValue.trim()) event.currentTarget.form?.requestSubmit();
   }
 }}
 aria-invalid={!!errors.message}
 aria-describedby={errors.message ? 'chat-question-error' : undefined}
 disabled={isLoading}
 rows={3}
 {...questionField}
 ref={element => { questionField.ref(element); questionRef.current = element; }}
 />
 {errors.message && <p id="chat-question-error" role="alert">{errors.message.message}</p>}
 {draftFailure && <p role="alert">{draftFailure.message}</p>}
 {showRegulationMentions && (
 <div className="chat-regulation-mentions" data-picker={pickerOpen}>
 {pickerOpen && (
   <div className="chat-picker-tools">
     <div className="chat-picker-search" ref={pickerSearchRef}>
       <OfficeSearch label="ابحث باسم اللائحة أو رقمها" compactPlaceholder="الاسم أو الرقم" value={pickerSearch}
         onEnter={() => pickerOptionsRef.current?.querySelector<HTMLButtonElement>('button[role="option"]')?.focus()}
         onChange={setPickerSearch}/>
     </div>
     <OfficeButton secondary onClick={closeRegulationPicker}>إلغاء</OfficeButton>
   </div>
 )}
 <div ref={pickerOptionsRef} role="listbox" aria-label="اختر لائحة داخلية">
 {!currentLookup || currentLookup.status === 'pending' ? (
 <OfficePlaceholder label="جارٍ تحميل اللوائح..." />
 ) : currentLookup.status === 'failed' ? <button type="button" className="office-link" onClick={() => setLookupRetry(count => count + 1)}>تعذّر تحميل اللوائح · إعادة المحاولة</button> : currentLookup.options.length > 0 ? (
 currentLookup.options.map((regulation) => (
 <button
 key={regulation.id}
 type="button"
 className="chat-regulation-option"
 onClick={() => selectRegulationMention(regulation)}
 role="option"
 aria-selected={false}
 >
 <strong>{regulation.title}</strong>
 <span>
 {[regulation.regulationNumber, regulation.issuingAuthority].filter(Boolean).join(' - ') || 'لائحة داخلية'}
 </span>
 </button>
 ))
 ) : (
 <div className="chat-regulation-empty">لا توجد لائحة مطابقة</div>
 )}
 </div>
 </div>
 )}
 </div>
 {selectedRegulation && (
 <div className="chat-selected-regulation">
 <Paperclip size={16} strokeWidth={1.65} aria-hidden/>
 <span>{[selectedRegulation.title, selectedRegulation.regulationNumber, selectedRegulation.issuingAuthority].filter(Boolean).join(' · ')}</span>
 <button type="button" disabled={isLoading} onClick={removeSelectedRegulation} aria-label="إزالة اللائحة المختارة">×</button>
 </div>
 )}
 <div className="chat-footer-actions">
 <OfficeButton type="submit" icon={Send} disabled={isLoading || !messageValue.trim()} aria-busy={isLoading}>
   {draftFailure ? 'إعادة إرسال السؤال' : 'إرسال السؤال'}
 </OfficeButton>
 {!library && <button type="button" className="office-link" disabled={isLoading} aria-expanded={pickerOpen}
   onClick={() => {
     if (pickerOpen) closeRegulationPicker();
     else { setPickerSearch(''); setPickerOpen(true); }
   }}><Paperclip size={18} aria-hidden/>{selectedRegulation ? 'تغيير اللائحة' : 'إرفاق لائحة'}</button>}
 <span className="chat-length" dir="ltr">{messageValue.length.toLocaleString('ar-EG')} / ١٬٠٠٠</span>
 </div>
 </form></div>
 <div className="chat-notes">
   <span>أول ٥ ردود ناجحة للحساب مجانية، وبعدها نقطة لكل رد ناجح.</span>
   <span className="chat-key"><kbd dir="ltr">Ctrl / ⌘ + Enter</kbd> للإرسال</span>
 </div>
 {!hasHistory && !messageValue.trim() && !showRegulationMentions && <div className="chat-starters">
   {(library ? libraryStarters : starters).map(({icon: Icon, title, text}) =>
     <button key={title} type="button" onClick={() => {
       setValue('message', text, {shouldDirty:true, shouldValidate:true});
       questionRef.current?.focus();
       questionRef.current?.setSelectionRange(text.length, text.length);
     }}><Icon size={20} aria-hidden/>{title}</button>)}
 </div>}
 {past.length > 0 && <section className="chat-past" aria-labelledby="chat-past-title">
   <div className="chat-past-head">
     <h2 id="chat-past-title">محادثات سابقة</h2>
     <button type="button" className="office-link" disabled={isLoading} onClick={() => setClearingPast(true)}>حذف المحادثات السابقة</button>
   </div>
   <p>آخر ١٠ محادثات، وتُحذف عند إغلاق النافذة.</p>
   <ul>{past.map((item, index) => <li key={item.messages[0].id + index}>
     <button type="button" disabled={isLoading} onClick={() => openConversation(item)}>
       <MessagesSquare size={18} strokeWidth={1.65} aria-hidden/><span>{conversationTitle(item)}</span>
     </button>
   </li>)}</ul>
 </section>}
 </div>
 </Container>
 <ConfirmDialog isOpen={clearingPast} onClose={() => setClearingPast(false)} danger
   onConfirm={() => { setPast(savePastConversations(userId, [])); setClearingPast(false); }}
   title="حذف المحادثات السابقة؟" description="ستُحذف المحادثات السابقة من هذه النافذة نهائيًا. المحادثة المفتوحة لن تتأثر."
   confirmText="حذف" cancelText="إلغاء" />
 </section>
 );
};

const Chat = ({ library }: { library?: boolean }) => {
 const userId = useAppSelector(state => state.auth.user?.userId);
 return <ChatWorkspace key={userId} lawyerId={userId} library={library}/>;
};

export default Chat;
