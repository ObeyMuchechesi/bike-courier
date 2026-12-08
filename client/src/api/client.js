import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let refreshRequest = null;
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;
    const requestUrl = config?.url || '';
    const isAuthRequest = /\/auth\/(login|register|refresh|logout)(\?|$)/.test(requestUrl);
    const mustSignOut = error.response?.status === 403 &&
      ['BLOCKED', 'FLEET_DEACTIVATED'].includes(error.response?.data?.error);
    if (mustSignOut) {
      localStorage.removeItem('token');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('sessionUser');
      window.dispatchEvent(new Event('session-expired'));
      return Promise.reject(error);
    }
    if (error.response?.status !== 401 || !config || config._sessionRetried || isAuthRequest) {
      return Promise.reject(error);
    }

    const refreshToken = localStorage.getItem('refreshToken');
    if (!refreshToken) return Promise.reject(error);
    config._sessionRetried = true;

    try {
      if (!refreshRequest) {
        refreshRequest = axios
          .post(`${api.defaults.baseURL}/auth/refresh`, { refreshToken })
          .then(({ data }) => {
            if (!data.token) throw new Error('Session refresh did not return an access token.');
            localStorage.setItem('token', data.token);
            return data.token;
          })
          .finally(() => {
            refreshRequest = null;
          });
      }

      const token = await refreshRequest;
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
      return api(config);
    } catch (refreshError) {
      if ([401, 403].includes(refreshError.response?.status)) {
        localStorage.removeItem('token');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('sessionUser');
        window.dispatchEvent(new Event('session-expired'));
      }
      return Promise.reject(error);
    }
  }
);

export const errorMessage = (error, fallback = 'Something went wrong.') =>
  error?.response?.data?.message || fallback;

export const isInsufficientFunds = (error) =>
  error?.response?.status === 402 || error?.response?.data?.error === 'INSUFFICIENT_BALANCE';
