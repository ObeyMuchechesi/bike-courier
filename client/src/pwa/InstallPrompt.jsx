import { useEffect, useState } from 'react';
import { Modal } from '../components/ui';
import { useInstallPrompt } from './useInstallPrompt';

const STORAGE_KEY = 'bikecourier_install_dismissed';
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

export default function InstallPrompt() {
  const { canInstall, installed, platform, promptInstall } = useInstallPrompt();
  const [visible, setVisible] = useState(false);
  const [iosOpen, setIosOpen] = useState(false);

  useEffect(() => {
    if (installed || (!canInstall && platform !== 'ios' && platform !== 'in-app-browser')) return undefined;
    const dismissedAt = Number(localStorage.getItem(STORAGE_KEY) || 0);
    if (Date.now() - dismissedAt < DISMISS_MS) return undefined;
    const timer = setTimeout(() => setVisible(true), 3000);
    return () => clearTimeout(timer);
  }, [installed, canInstall, platform]);

  if (installed || !visible) return null;

  const dismiss = () => {
    localStorage.setItem(STORAGE_KEY, String(Date.now()));
    setVisible(false);
  };

  const title = platform === 'in-app-browser' ? 'Open in your browser' : 'Install BikeCourier';
  const body =
    platform === 'in-app-browser'
      ? 'Tap ••• then Open in Safari or Chrome to install.'
      : platform === 'ios'
        ? 'Tap Share, then Add to Home Screen.'
        : 'Faster opening and an app-like full-screen view.';

  return (
    <>
      <div className="fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md md:bottom-4">
        <div className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sheet ring-1 ring-slate-200">
          <img src="/icons/icon-96.png" alt="" className="h-11 w-11 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">{title}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{body}</p>
          </div>
          {platform === 'ios' && (
            <button
              type="button"
              onClick={() => setIosOpen(true)}
              className="shrink-0 rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white"
            >
              Show me
            </button>
          )}
          {canInstall && (
            <button
              type="button"
              onClick={async () => {
                const { outcome } = await promptInstall();
                if (outcome === 'accepted') setVisible(false);
              }}
              className="shrink-0 rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white"
            >
              Install
            </button>
          )}
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss install prompt"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      </div>

      <Modal open={iosOpen} onClose={() => setIosOpen(false)} title="Add to Home Screen" description="Install BikeCourier from Safari in three steps.">
        <ol className="space-y-4 text-sm text-slate-700">
          <Step n={1}>Tap the Share button at the bottom of Safari.</Step>
          <Step n={2}>Scroll down and tap Add to Home Screen.</Step>
          <Step n={3}>Tap Add in the top-right corner.</Step>
        </ol>
        <button type="button" onClick={() => setIosOpen(false)} className="btn-primary mt-6 w-full">
          Got it
        </button>
      </Modal>
    </>
  );
}

function Step({ n, children }) {
  return (
    <li className="flex items-center gap-3">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{n}</span>
      <span>{children}</span>
    </li>
  );
}
