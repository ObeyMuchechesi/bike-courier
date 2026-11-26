import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export const errorMessage = (error, fallback = 'Something went wrong.') =>
  error?.response?.data?.message || fallback;

export const isInsufficientFunds = (error) =>
  error?.response?.status === 402 || error?.response?.data?.error === 'INSUFFICIENT_BALANCE';
