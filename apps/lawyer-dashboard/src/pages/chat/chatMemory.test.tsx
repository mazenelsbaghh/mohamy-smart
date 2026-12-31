import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import Chat from './Chat';
import { chatHistory, type ChatMessage } from './chatConversation';

vi.mock('../../APIs/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const answer = (content: string) => ({ data: { data: { conversationId: 'talk-1', messages: [{ role: 'assistant', content }] } } });

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function openChat(userId = 'lawyer-a') {
  const store = configureStore({ reducer: { auth: () => ({ user: { userId } }) } });
  return render(<Provider store={store}><MemoryRouter><Chat /></MemoryRouter></Provider>);
}
async function ask(question: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'اكتب سؤالك القانوني' }), { target: { value: question } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'إرسال السؤال' })); });
}

it('sends the earlier messages and keeps the conversation after a refresh until a new one starts', async () => {
  vi.mocked(api.post).mockResolvedValueOnce(answer('الرد الأول')).mockResolvedValueOnce(answer('الرد الثاني'));
  const page = openChat();
  await ask('ما مدة الاستئناف؟');
  await screen.findByText('الرد الأول');
  expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty('history');
  page.unmount();

  openChat();
  expect(screen.getByText('الرد الأول')).toBeInTheDocument();
  await ask('ومن أي تاريخ تبدأ؟');
  await screen.findByText('الرد الثاني');
  expect(vi.mocked(api.post).mock.calls[1][1]).toMatchObject({
    message: 'ومن أي تاريخ تبدأ؟', conversationId: 'talk-1',
    history: [{ role: 'user', content: 'ما مدة الاستئناف؟' }, { role: 'assistant', content: 'الرد الأول' }],
  });

  fireEvent.click(screen.getByRole('button', { name: 'محادثة جديدة' }));
  await waitFor(() => expect(screen.queryByText('الرد الأول')).toBeNull());
  cleanup();
  openChat();
  expect(screen.queryByText('الرد الأول')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'ما مدة الاستئناف؟' }));
  expect(await screen.findByText('الرد الثاني')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'محادثات سابقة' })).toBeNull();
});

it('files a late answer under the earlier conversation that asked for it', async () => {
  let finish!: (value: unknown) => void;
  vi.mocked(api.post).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const page = openChat();
  await ask('سؤال مؤجل');
  page.unmount();
  openChat();
  fireEvent.click(screen.getByRole('button', { name: 'محادثة جديدة' }));
  await act(async () => { finish(answer('رد وصل لاحقًا')); });
  expect(screen.queryByText('رد وصل لاحقًا')).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'سؤال مؤجل' }));
  expect(await screen.findByText('رد وصل لاحقًا')).toBeInTheDocument();
});

it('keeps an answer that arrives after the page was closed', async () => {
  let finish!: (value: unknown) => void;
  vi.mocked(api.post).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const page = openChat();
  await ask('سؤال طويل');
  page.unmount();
  openChat();
  expect(screen.getByRole('alert')).toHaveTextContent('لم يصل الرد قبل مغادرة الصفحة.');
  await act(async () => { finish(answer('رد متأخر')); });
  expect(await screen.findByText('رد متأخر')).toBeInTheDocument();
  expect(screen.queryByText('لم يصل الرد قبل مغادرة الصفحة.')).toBeNull();
});

it('does not show one lawyer another lawyer\'s conversation', async () => {
  vi.mocked(api.post).mockResolvedValueOnce(answer('رد خاص'));
  const page = openChat();
  await ask('سؤال خاص');
  await screen.findByText('رد خاص');
  page.unmount();
  openChat('lawyer-b');
  expect(screen.queryByText('رد خاص')).toBeNull();
});

it('limits the history to the last 12 answered messages of 4000 characters', () => {
  const messages: ChatMessage[] = Array.from({ length: 15 }, (_, index) => ({
    id: String(index), role: index % 2 ? 'assistant' : 'user', content: `${index}`.padEnd(5000, 'ن'),
  }));
  messages.push({ id: 'failed', role: 'user', content: 'فشل', failed: { question: 'فشل', regulation: null, message: '' } });
  const history = chatHistory(messages);
  expect(history).toHaveLength(12);
  expect(history[0].content.startsWith('3')).toBe(true);
  expect(history.every(item => item.content.length === 4000 && Object.keys(item).length === 2)).toBe(true);
});
