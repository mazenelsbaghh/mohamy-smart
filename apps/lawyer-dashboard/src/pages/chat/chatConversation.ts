import { caseContentKey } from '../../utils/caseContentStorage';
import type { ChatAttachment } from './chatDraft';

type Question = { question: string; regulation: ChatAttachment | null };

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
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
    .map(({ role, content }) => ({ role, content: content.slice(0, historyMessageLength) }));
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
