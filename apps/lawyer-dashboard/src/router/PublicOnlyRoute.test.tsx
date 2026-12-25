import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import PublicOnlyRoute from './PublicOnlyRoute';

vi.mock('../redux/auth/thunk/thunkAuthMe', () => ({
  default: () => ({ type: 'auth/me/pending' }),
}));

describe('Account entry', () => {
  it.each([
    ['login', 'login'],
    ['sign-up', 'signup'],
    ['verify-phone', 'otp'],
    ['forgot-password', 'recovery'],
  ])('keeps a non-interactive skeleton until the session resolves on %s', (page, view) => {
    const store = configureStore({ reducer: {
      auth: (state = { status: 'unknown', user: null }, action) =>
        action.type === 'guest' ? { ...state, status: 'unauthenticated' } : state,
    } });
    const { container } = render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/auth/' + page]}>
          <Routes>
            <Route element={<PublicOnlyRoute />}>
              <Route path="/auth" element={<section className="card"><Outlet /></section>}>
                <Route path=":page" element={<h1>نموذج الحساب</h1>} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>,
    );
    const status = screen.getByRole('status');
    expect(status.querySelector('.ms-auth')).toHaveAttribute('data-view', view);
    expect(status.querySelector('.ms-auth-card')).toBeInTheDocument();
    expect(status.querySelector('input, button, a, [tabindex]')).toBeNull();
    expect(container.querySelector('.card')).toBeNull();
    expect(status.firstElementChild).toHaveClass('ms-label');
    act(() => { store.dispatch({ type: 'guest' }); });
    expect(screen.getByRole('heading')).toHaveTextContent('نموذج الحساب');
    expect(screen.queryByRole('status')).toBeNull();
  });
});
