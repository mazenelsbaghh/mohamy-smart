import { describe, it, expect, vi, beforeEach } from'vitest';
import { fireEvent, render, screen } from'@testing-library/react';
import { MemoryRouter, Routes, Route } from'react-router-dom';
import { Provider } from'react-redux';
import { configureStore } from'@reduxjs/toolkit';
import ProtectedRoute from'./ProtectedRoute';

// Keep the session check pending without sending a real HTTP request in jsdom.
vi.mock('../redux/auth/thunk/thunkAuthMe', () => ({
 default: () => ({ type: 'auth/me/pending' }),
}));

function makeStore(authState: Record<string, unknown>) {
 return configureStore({
 reducer: {
 auth: () => authState,
 },
 });
}

function renderWithRouter(store: ReturnType<typeof makeStore>) {
 return render(
 <Provider store={store}>
 <MemoryRouter initialEntries={['/dashboard']}>
 <Routes>
 <Route element={<ProtectedRoute />}>
 <Route path="/dashboard" element={<div data-testid="dashboard-content">Dashboard</div>} />
 </Route>
 <Route path="/auth/login" element={<div data-testid="login-page">Login</div>} />
 </Routes>
 </MemoryRouter>
 </Provider>
 );
}

describe('ProtectedRoute', () => {
 beforeEach(() => {
 localStorage.clear();
 vi.clearAllMocks();
 });

 it('shows the saved office theme while the session is checked', () => {
 localStorage.setItem('theme', 'dark');
 const store = makeStore({ user: null, status:'unknown' });
 renderWithRouter(store);
 const loading = screen.getByRole('status');
 expect(loading).toHaveTextContent('جارٍ فتح المكتب…');
 expect(loading.closest('.office-opening')).toHaveClass('dark');
 expect(screen.queryByTestId('dashboard-content')).not.toBeInTheDocument();
 expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
 });

 it('redirects to login when unauthenticated', () => {
 const store = makeStore({ user: null, status:'unauthenticated' });
 renderWithRouter(store);
 expect(screen.getByTestId('login-page')).toBeInTheDocument();
 });

 it('offers a retry instead of the login form when the session cannot be checked', () => {
 const store = makeStore({ user: { userId:'1' }, status:'unreachable' });
 const dispatch = vi.spyOn(store, 'dispatch');
 renderWithRouter(store);
 expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
 expect(dispatch).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
 expect(dispatch).toHaveBeenCalledTimes(1);
 });

 it('renders protected content when authenticated', () => {
 const store = makeStore({
 user: { userId:'1', fullName:'Lawyer', roles: ['Lawyer'] },
 status:'authenticated',
 });
 renderWithRouter(store);
 expect(screen.getByTestId('dashboard-content')).toBeInTheDocument();
 });
});
