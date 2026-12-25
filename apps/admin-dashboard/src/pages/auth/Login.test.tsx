import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError, type AxiosResponse } from 'axios';
import { expect, it, vi } from 'vitest';
import auth from '../../redux/auth/authSlice';
import { showErrorToast } from '../../utils/toastHelpers';
import Login from './Login';

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('../../APIs/api', () => ({ default: api, fetchCsrfToken: vi.fn() }));
vi.mock('sileo', () => ({ sileo: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../utils/toastHelpers', () => ({ showErrorToast: vi.fn(), showSuccessToast: vi.fn() }));

it('asks for the authenticator code only when the account needs it', async () => {
  api.post.mockRejectedValueOnce(new AxiosError('x', undefined, undefined, undefined, {
    status: 403, data: { message: 'أدخل رمز التحقق من تطبيق المصادقة.', errors: ['TwoFactorRequired'] },
  } as AxiosResponse)).mockResolvedValueOnce({ data: { data: { userId: '1', roles: ['Admin'] } } });
  render(<Provider store={configureStore({ reducer: { auth } })}><MemoryRouter><Login /></MemoryRouter></Provider>);
  expect(screen.queryByLabelText('رمز التحقق')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('البريد الإلكتروني'), { target: { value: 'admin@example.test' } });
  fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'TestPass@1' } });
  fireEvent.click(screen.getByRole('button', { name: /تسجيل الدخول/ }));
  fireEvent.change(await screen.findByLabelText('رمز التحقق'), { target: { value: '123456' } });
  expect(screen.getByText('أدخل رمز التحقق من تطبيق المصادقة.')).toBeInTheDocument();
  expect(showErrorToast).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /تسجيل الدخول/ }));
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
  expect((api.post.mock.calls[1][1] as FormData).get('TwoFactorCode')).toBe('123456');
});
