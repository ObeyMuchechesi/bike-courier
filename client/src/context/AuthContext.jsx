import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [wallet, setWallet] = useState({ balance: 0, currency: 'USD' });
  const [fees, setFees] = useState(null);
  const [payments, setPayments] = useState({ paynow: false });
  const [loading, setLoading] = useState(true);

  const applySession = useCallback((data) => {
    if (data.token) localStorage.setItem('token', data.token);
    if (data.refreshToken) localStorage.setItem('refreshToken', data.refreshToken);
    if (data.user) {
      localStorage.setItem('sessionUser', JSON.stringify(data.user));
      setUser(data.user);
    }
    if (data.wallet) setWallet(data.wallet);
    if (data.fees) setFees(data.fees);
    if (data.payments) setPayments(data.payments);
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('sessionUser');
    setUser(null);
    setWallet({ balance: 0, currency: 'USD' });
    setFees(null);
    setPayments({ paynow: false });
  }, []);

  const loadSession = useCallback(async () => {
    const token = localStorage.getItem('token');
    const refreshToken = localStorage.getItem('refreshToken');
    let cachedUser = null;
    try {
      cachedUser = JSON.parse(localStorage.getItem('sessionUser') || 'null');
    } catch {
      localStorage.removeItem('sessionUser');
    }

    if (cachedUser) setUser(cachedUser);
    if (!token && !refreshToken) {
      setLoading(false);
      return null;
    }
    try {
      if (refreshToken) {
        const { data } = await api.post('/auth/refresh', { refreshToken });
        applySession(data);
        return data.user;
      }
      const { data } = await api.get('/auth/me');
      applySession(data);
      return data.user;
    } catch (error) {
      if ([401, 403].includes(error.response?.status)) {
        localStorage.removeItem('token');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('sessionUser');
        setUser(null);
      } else if (cachedUser) {
        setUser(cachedUser);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [applySession]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    const expireSession = () => clearSession();
    window.addEventListener('session-expired', expireSession);
    return () => window.removeEventListener('session-expired', expireSession);
  }, [clearSession]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    applySession(data);
    setLoading(false);
    return data.user;
  };

  const register = async (payload) => {
    const { data } = await api.post('/auth/register', payload);
    applySession(data);
    setLoading(false);
    return data.user;
  };

  const establishSession = (data) => {
    applySession(data);
    setLoading(false);
  };

  const logout = async () => {
    const refreshToken = localStorage.getItem('refreshToken');
    const pushToken = localStorage.getItem('pushToken');
    try {
      if (pushToken) {
        await api.delete('/notifications/subscriptions', { data: { token: pushToken } });
      }
    } catch (error) {
      console.error('Could not remove the browser notification subscription during sign-out.', error);
    }
    try {
      if (refreshToken) await api.post('/auth/logout', { refreshToken });
    } catch (error) {
      console.error('Could not revoke the server session during sign-out.', error);
    } finally {
      localStorage.removeItem('pushToken');
      clearSession();
    }
  };

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/me');
      applySession(data);
      return data;
    } catch {
      return null;
    }
  }, [applySession]);

  const updateProfile = async (payload) => {
    const { data } = await api.patch('/auth/me', payload);
    setUser(data.user);
    return data.user;
  };

  const value = {
    user,
    wallet,
    setWallet,
    fees,
    payments,
    loading,
    login,
    register,
    establishSession,
    logout,
    refresh,
    updateProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
