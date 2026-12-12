import type { TInternalRegulationSummary } from '../../types/types';

export type ChatAttachment = Pick<TInternalRegulationSummary, 'id' | 'title' | 'regulationNumber' | 'issuingAuthority'>;

type ChatDraft = {
  message: string;
  regulation: ChatAttachment | null;
};

const emptyDraft: ChatDraft = { message: '', regulation: null };
const storageKey = (userId: string) => 'office:chat-draft:' + userId;

export function readChatDraft(userId?: string): ChatDraft {
  if (!userId) return emptyDraft;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? 'null');
    if (!saved || typeof saved.message !== 'string') return emptyDraft;
    const regulation = saved.regulation;
    return {
      message: saved.message,
      regulation: typeof regulation?.id === 'string' && typeof regulation.title === 'string'
        ? {
          id: regulation.id,
          title: regulation.title,
          regulationNumber: typeof regulation.regulationNumber === 'string' ? regulation.regulationNumber : undefined,
          issuingAuthority: typeof regulation.issuingAuthority === 'string' ? regulation.issuingAuthority : undefined,
        } : null,
    };
  } catch {
    return emptyDraft;
  }
}

export function saveChatDraft(userId: string, message: string, regulation: ChatAttachment | null) {
  try {
    if (!message.trim() && !regulation) {
      sessionStorage.removeItem(storageKey(userId));
      return;
    }
    const attachment = regulation ? {
      id: regulation.id,
      title: regulation.title,
      regulationNumber: regulation.regulationNumber,
      issuingAuthority: regulation.issuingAuthority,
    } : null;
    sessionStorage.setItem(storageKey(userId), JSON.stringify({ message, regulation: attachment }));
  } catch { /* Browser storage is optional. */ }
}
