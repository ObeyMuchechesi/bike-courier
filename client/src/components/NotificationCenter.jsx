import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { getSupportedMessaging, vapidKey } from '../lib/firebase';
import { dateTime } from '../lib/format';
import useSystemTheme from '../lib/useSystemTheme';
import { Notice } from './ui';

export default function NotificationCenter() {
  const { user } = useAuth();
  const darkTheme = useSystemTheme();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pushConfigured, setPushConfigured] = useState(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pushBusy, setPushBusy] = useState(false);
  const panelTheme = darkTheme ? 'border-white/10 bg-[#17191d]' : 'border-slate-200 bg-white';
  const mutedText = darkTheme ? 'text-gray-400' : 'text-slate-500';
  const primaryText = darkTheme ? 'text-white' : 'text-slate-900';
  const currentUserId = useRef(user?._id);
  currentUserId.current = user?._id;

  useEffect(() => {
    setNotifications([]);
    setUnreadCount(0);
    setError('');
    setOpen(false);
  }, [user?._id]);

  const load = useCallback(async () => {
    if (!user) return;
    const requestedUserId = user._id;
    try {
      const { data } = await api.get('/notifications');
      if (currentUserId.current !== requestedUserId) return;
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
      setPushConfigured(Boolean(data.pushConfigured));
    } catch (err) {
      if (currentUserId.current === requestedUserId) {
        setError(errorMessage(err, 'Could not load notifications.'));
      }
    }
  }, [user]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 20000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const token = localStorage.getItem('pushToken');
    if (!user || !token) return;
    api.post('/notifications/subscriptions', { token }).catch((err) => {
      console.error('Could not associate this browser notification subscription with the signed-in user.', err);
    });
  }, [user?._id]);

  useEffect(() => {
    let unsubscribe;
    let active = true;
    const listen = async () => {
      try {
        const messaging = await getSupportedMessaging();
        if (messaging && active) {
          const { onMessage } = await import('firebase/messaging');
          if (!active) return;
          unsubscribe = onMessage(messaging, (payload) => {
            const title = payload.notification?.title || 'You have a new notification.';
            const body = payload.notification?.body || '';
            const url = payload.data?.url || '/';
            setNotice(title);
            load();
            if ('Notification' in window && window.Notification.permission === 'granted') {
              navigator.serviceWorker.ready
                .then((registration) =>
                  registration.showNotification(title, {
                    body,
                    icon: '/icons/icon-192.png',
                    badge: '/icons/icon-96.png',
                    data: { url },
                  })
                )
                .catch((err) => console.error('Could not display a foreground push notification.', err));
            }
          });
        }
      } catch (err) {
        console.error('Could not listen for foreground push messages.', err);
      }
    };
    if (user) listen();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [load, user]);

  const enablePush = async () => {
    setError('');
    setNotice('');
    setPushBusy(true);
    try {
      if (!pushConfigured || !vapidKey) {
        throw new Error('Browser push needs the Firebase VAPID public key and server credentials. In-app notifications are available now.');
      }
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        throw new Error('This browser does not support web push notifications.');
      }
      const messaging = await getSupportedMessaging();
      if (!messaging) throw new Error('Firebase messaging is not supported in this browser.');
      const { getToken } = await import('firebase/messaging');
      const permission = await window.Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Notification permission was not granted.');
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      await navigator.serviceWorker.ready;
      const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
      if (!token) throw new Error('Firebase did not return a browser push token.');
      await api.post('/notifications/subscriptions', { token });
      localStorage.setItem('pushToken', token);
      setNotice('Browser notifications are enabled on this device.');
    } catch (err) {
      setError(errorMessage(err, err.message || 'Could not enable browser notifications.'));
    } finally {
      setPushBusy(false);
    }
  };

  const markRead = async (item) => {
    if (!item.readAt) {
      try {
        await api.patch(`/notifications/${item._id}/read`);
      } catch (err) {
        setError(errorMessage(err, 'Could not update that notification.'));
        return;
      }
    }
    setOpen(false);
    if (item.url) navigate(item.url);
    load();
  };

  const markAllRead = async () => {
    try {
      await api.post('/notifications/read-all');
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not mark notifications as read.'));
    }
  };

  if (!user) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => { setOpen((value) => !value); setError(''); }}
        className={`relative grid h-10 w-10 place-items-center rounded-xl transition ${
          darkTheme ? 'text-gray-200 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-100'
        }`}
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true">
          <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {unreadCount > 0 && <span className="absolute right-1 top-1 min-w-4 rounded-full bg-rose-600 px-1 text-[9px] font-bold leading-4 text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>}
      </button>

      {open && (
        <div className={`absolute right-0 top-12 z-[70] w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border shadow-2xl ${panelTheme}`}>
          <div className={`flex items-center justify-between border-b p-4 ${darkTheme ? 'border-white/10' : 'border-slate-100'}`}>
            <div><h2 className={`font-bold ${primaryText}`}>Notifications</h2><p className={`text-xs ${mutedText}`}>{unreadCount} unread</p></div>
            <button type="button" onClick={markAllRead} disabled={!unreadCount} className={`text-xs font-semibold disabled:opacity-40 ${darkTheme ? 'text-emerald-300' : 'text-emerald-700'}`}>Mark all read</button>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.map((item) => (
              <button
                type="button"
                key={item._id}
                onClick={() => markRead(item)}
                className={`block w-full border-b p-4 text-left transition ${
                  darkTheme
                    ? `border-white/10 hover:bg-white/5 ${item.readAt ? '' : 'bg-emerald-500/10'}`
                    : `border-slate-100 hover:bg-slate-50 ${item.readAt ? '' : 'bg-emerald-50/60'}`
                }`}
              >
                <span className="flex items-start justify-between gap-2">
                  <span className={`text-sm font-semibold ${primaryText}`}>{item.title}</span>
                  {!item.readAt && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-600" />}
                </span>
                <span className={`mt-1 block text-sm ${darkTheme ? 'text-gray-300' : 'text-slate-600'}`}>{item.body}</span>
                <span className={`mt-2 block text-[11px] ${mutedText}`}>{dateTime(item.createdAt)}</span>
              </button>
            ))}
            {!notifications.length && <p className={`p-5 text-sm ${mutedText}`}>You are all caught up.</p>}
          </div>
          <div className={`space-y-2 border-t p-3 ${darkTheme ? 'border-white/10' : 'border-slate-100'}`}>
            {error && <Notice tone="error">{error}</Notice>}
            {notice && <Notice tone="success">{notice}</Notice>}
            {(pushConfigured === false || !vapidKey) && (
              <p className={`text-xs leading-relaxed ${mutedText}`}>
                Phone alerts need Firebase Web Push configured on the server and the app. In-app alerts still work.
              </p>
            )}
            <button type="button" onClick={enablePush} disabled={pushBusy} className={`w-full rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50 ${darkTheme ? 'bg-white/10 text-gray-200 hover:bg-white/20' : 'bg-slate-100 text-slate-700'}`}>
              {pushBusy ? 'Enabling…' : 'Enable phone notifications'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
