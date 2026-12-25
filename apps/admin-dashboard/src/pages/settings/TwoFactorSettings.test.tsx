import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import TwoFactorSettings from './TwoFactorSettings';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../APIs/api', () => ({ default: api }));
const reply = (data: object) => ({ data: { data } });

beforeEach(() => { vi.resetAllMocks(); });

it('shows the setup key, confirms the code and reveals recovery codes once', async () => {
  api.get.mockResolvedValue(reply({ enabled: false }));
  api.post.mockResolvedValueOnce(reply({ enabled: false, secret: 'ABCDEF', setupUri: 'otpauth://totp/x' }))
    .mockResolvedValueOnce(reply({ enabled: true, recoveryCodes: ['AAAA-BBBB'] }));
  render(<TwoFactorSettings />);
  fireEvent.click(await screen.findByRole('button', { name: 'بدء التفعيل' }));
  await screen.findByText('ABCDEF');
  fireEvent.change(screen.getByLabelText('رمز التحقق'), { target: { value: ' 123456 ' } });
  fireEvent.click(screen.getByRole('button', { name: 'تأكيد التفعيل' }));
  await screen.findByText('AAAA-BBBB');
  expect(api.post).toHaveBeenLastCalledWith('Auth/admin/two-factor/enable', { code: '123456' });
  expect(screen.queryByText('ABCDEF')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'إيقاف التحقق بخطوتين' })).toBeDisabled();
});
