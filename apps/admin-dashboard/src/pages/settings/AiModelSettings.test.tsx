import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import aiModelConfig from '../../redux/aiModelConfig/aiModelConfigSlice';
import AiModelSettings from './AiModelSettings';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
vi.mock('../../APIs/api', () => ({ default: api }));
vi.mock('../../utils/toastHelpers', () => ({ showErrorToast: vi.fn(), showSuccessToast: vi.fn() }));

const configs = [
  { stepType: 1, displayName: 'تحليل الوقائع', category: 'التحليل', modelIdentifier: 'gemini-3.5-flash' },
  { stepType: 23, displayName: 'مراجعة التعارضات', category: 'التحقق', modelIdentifier: 'gemini-3-flash-preview' },
];
function mount(models: string[] = []) {
  const store = configureStore({ reducer: { aiModelConfig } });
  api.get.mockImplementation(async (url: string) => ({
    data: { data: url.endsWith('/openai') ? { configured: !!models.length, models } : configs },
  }));
  render(<Provider store={store}><AiModelSettings /></Provider>);
  return store;
}
const response = (models: string[]) => ({ data: { data: { configured: true, models } } });

describe('OpenAI model settings', () => {
  beforeEach(() => { vi.resetAllMocks(); });
  it('discovers models on key save, keeps secrets out of Redux and only updates changed steps', async () => {
    const store = mount();
    const field = await screen.findByLabelText('مفتاح OpenAI API');
    const refresh = screen.getByRole('button', { name: 'جلب أحدث النماذج' });
    expect(refresh).toBeDisabled();
    expect(field).toHaveAttribute('type', 'password');
    const key = 'sk-proj-test-placeholder';
    fireEvent.change(field, { target: { value: key } });
    api.put.mockResolvedValueOnce(response(['gpt-5.4-mini']));
    fireEvent.click(screen.getByRole('button', { name: 'تحقّق واحفظ المفتاح' }));
    await screen.findByText('المفتاح محفوظ');
    expect(api.put).toHaveBeenCalledWith('AiModelConfig/openai/key', { apiKey: key });
    expect(field).toHaveValue('');
    expect(JSON.stringify(store.getState())).not.toContain(key);
    expect(refresh).toBeEnabled();
    const stage = screen.getByLabelText('مراجعة التعارضات');
    const save = screen.getByRole('button', { name: 'حفظ إعدادات المراحل' });
    expect(save).toBeDisabled();
    fireEvent.change(stage, { target: { value: 'gpt-5.4-mini' } });
    api.post.mockResolvedValueOnce(response(['gpt-6.3-astra', 'gpt-5.4-mini']));
    fireEvent.click(refresh);
    await screen.findByText('تم تحديث قائمة النماذج.');
    expect(api.post).toHaveBeenCalledWith('AiModelConfig/openai/refresh');
    expect(stage).toHaveValue('gpt-5.4-mini');
    fireEvent.click(screen.getByText('عرض النماذج من الأحدث إلى الأقدم'));
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual(['gpt-6.3-astra', 'gpt-5.4-mini']);
    expect(screen.getByLabelText('تحليل الوقائع')).toHaveValue('gemini-3.5-flash');
    api.put.mockResolvedValueOnce({ data: { data: [configs[0], { ...configs[1], modelIdentifier: 'gpt-5.4-mini' }] } });
    fireEvent.click(save);
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith('AiModelConfig', {
      configs: [{ stepType: 23, modelIdentifier: 'gpt-5.4-mini' }],
    }));
    await waitFor(() => expect(save).toBeDisabled());
  });

  it('retains the catalog on failure and flags a pending choice removed by later discovery', async () => {
    mount(['gpt-5.4-mini']);
    const refresh = await screen.findByRole('button', { name: 'جلب أحدث النماذج' });
    const stage = screen.getByLabelText('تحليل الوقائع');
    fireEvent.change(stage, { target: { value: 'gpt-5.4-mini' } });
    api.post.mockRejectedValueOnce(new Error('network unavailable'));
    fireEvent.click(refresh);
    await screen.findByRole('alert');
    expect(stage).toHaveValue('gpt-5.4-mini');
    api.post.mockResolvedValueOnce(response(['gpt-6.3-astra']));
    fireEvent.click(refresh);
    await screen.findByText('النموذج غير متاح في القائمة الحالية');
    expect(screen.getByRole('button', { name: 'حفظ إعدادات المراحل' })).toBeDisabled();
    fireEvent.change(stage, { target: { value: 'gpt-6.3-astra' } });
    expect(screen.getByRole('button', { name: 'حفظ إعدادات المراحل' })).toBeEnabled();
  });
});
