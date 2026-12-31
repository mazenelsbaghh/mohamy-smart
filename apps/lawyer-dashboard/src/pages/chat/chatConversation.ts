import { caseContentKey } from '../../utils/caseContentStorage';
import type { Source } from '../../components/office/SourceList';
import type { ChatAttachment } from './chatDraft';

type Question = { question: string; regulation: ChatAttachment | null };

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Library texts behind an answer, in the order of the numbers in it. */
  sources?: Source[];
  /** References in the answer that the library did not supply. */
  unverified?: string[];
  /** Sent, and still waiting for the answer. */
  pending?: Question;
  failed?: Question & { message: string };
};

export type ChatConversation = { conversationId: string | null; messages: ChatMessage[] };

/** Fired when an answer arrives after its page was closed. */
export const chatAnswered = 'mohamy:chat-answered';

const historyLength = 12;
const historyMessageLength = 4000;
const storageKey = (userId: string) => caseContentKey('chat', userId);

export function chatHistory(messages: ChatMessage[]) {
  return messages
    .filter(message => !message.failed && !message.pending && message.content.trim())
    .slice(-historyLength)
    .map(({ role, content }) => ({ role, content: (role === 'assistant' ? content.replace(/ ?\[\d{1,2}\]/g, '') : content).slice(0, historyMessageLength) }));
}

export function withAnswer({ conversationId, messages }: ChatConversation, questionId: string, reply: ChatMessage, nextId?: string | null): ChatConversation {
  return {
    conversationId: nextId || conversationId,
    messages: messages.flatMap(message => message.id === questionId
      ? [{ id: message.id, role: message.role, content: message.content }, reply] : [message]),
  };
}

export function readConversation(userId?: string): ChatConversation {
  const empty: ChatConversation = { conversationId: null, messages: [] };
  if (!userId) return empty;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? 'null') as ChatConversation | null;
    if (!Array.isArray(saved?.messages)) return empty;
    return {
      conversationId: typeof saved.conversationId === 'string' ? saved.conversationId : null,
      messages: saved.messages
        .filter(message => typeof message?.id === 'string' && typeof message.content === 'string')
        .map(({ pending, ...message }) => pending
          ? { ...message, failed: { ...pending, message: 'لم يصل الرد قبل مغادرة الصفحة.' } } : message),
    };
  } catch { return empty; }
}

export function saveConversation(userId: string | undefined, conversation: ChatConversation) {
  if (!userId) return;
  try {
    if (conversation.messages.length) sessionStorage.setItem(storageKey(userId), JSON.stringify(conversation));
    else sessionStorage.removeItem(storageKey(userId));
  } catch { /* Browser storage is optional. */ }
}

const pastLimit = 10;
const pastKey = (userId: string) => caseContentKey('chat-past', userId);

/** Earlier conversations of this browser window, newest first. Signing out clears them. */
export function readPastConversations(userId?: string): ChatConversation[] {
  if (!userId) return [];
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(pastKey(userId)) ?? '[]');
    return Array.isArray(saved) ? saved.filter(item => Array.isArray(item?.messages) && item.messages.length) : [];
  } catch { return []; }
}

export function savePastConversations(userId: string | undefined, conversations: ChatConversation[]) {
  const kept = conversations.filter(item => item.messages.length).slice(0, pastLimit);
  if (userId) {
    try { sessionStorage.setItem(pastKey(userId), JSON.stringify(kept)); } catch { /* Browser storage is optional. */ }
  }
  return kept;
}

/** Stores an answer that arrived after its page closed, in whichever conversation asked the question. */
export function keepLateAnswer(userId: string, questionId: string, reply: ChatMessage, nextId?: string | null) {
  const asked = ({ messages }: ChatConversation) => messages.some(message => message.id === questionId);
  const open = readConversation(userId);
  if (asked(open)) saveConversation(userId, withAnswer(open, questionId, reply, nextId));
  else savePastConversations(userId, readPastConversations(userId)
    .map(item => asked(item) ? withAnswer(item, questionId, reply, nextId) : item));
}

export const conversationTitle = ({ messages }: ChatConversation) => {
  const question = messages.find(message => message.role === 'user')?.content.replace(/\s+/g, ' ').trim() || 'محادثة بدون عنوان';
  return question.length > 70 ? question.slice(0, 70) + '…' : question;
};
