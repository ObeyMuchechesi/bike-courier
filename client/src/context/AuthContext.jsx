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
    if (data.user) setUser(data.user);
    if (data.wallet) setWallet(data.wallet);
    if (data.fees) setFees(data.fees);
    if (data.payments) setPayments(data.payments);
  }, []);

  const loadSession = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) {
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get('/auth/me');
      applySession(data);
      return data.user;
    } catch {
      localStorage.removeItem('token');
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [applySession]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('token', data.token);
    applySession(data);
    setLoading(false);
    return data.user;
  };

  const register = async (payload) => {
    const { data } = await api.post('/auth/register', payload);
    localStorage.setItem('token', data.token);
    applySession(data);
    setLoading(false);
    return data.user;
  };

  const logout = () => {
    localStorage.removeItem('token');
    setUser(null);
    setWallet({ balance: 0, currency: 'USD' });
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
