import { getApp, getApps, initializeApp } from 'firebase/app';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDoChh3AoFY7ny4X-J6UgX_P3unbEyrRXw',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'bike-courier-64ca8.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'bike-courier-64ca8',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'bike-courier-64ca8.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '340082470254',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:340082470254:web:260eeff9fff320b5aa657f',
};

const isConfigured = Object.values(firebaseConfig).every(Boolean);
export const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY || '';
export const firebaseApp = isConfigured ? (getApps().length ? getApp() : initializeApp(firebaseConfig)) : null;

export const getSupportedMessaging = async () => {
  if (!firebaseApp) return null;
  const { getMessaging, isSupported } = await import('firebase/messaging');
  if (!(await isSupported())) return null;
  return getMessaging(firebaseApp);
};
