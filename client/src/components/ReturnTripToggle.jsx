import { useState } from 'react';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

/** Opt in to jobs that start near the drop-off of the delivery you are already carrying. */
export default function ReturnTripToggle() {
  const { user, updateProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const enabled = Boolean(user.returnTripEnabled);

  const toggle = async () => {
    setBusy(true);
    setMessage('');
    try {
      await updateProfile({ returnTripEnabled: !enabled });
    } catch (err) {
      setMessage(errorMessage(err, 'Could not update return trips.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl bg-white p-4 shadow-card ring-1 ring-ink-100">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-ink-900">Return-trip orders</p>
          <p className="mt-0.5 text-xs text-ink-500">
            While you are delivering, also see jobs within 3 km of your drop-off.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Return-trip orders"
          onClick={toggle}
          disabled={busy}
          className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-60 ${
            enabled ? 'bg-brand-500' : 'bg-ink-300'
          }`}
        >
          <span
            className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${
              enabled ? 'left-[22px]' : 'left-0.5'
            }`}
          />
        </button>
      </div>
      {message && <p className="mt-2 text-xs text-rose-600">{message}</p>}
    </div>
  );
}
