import { useState } from 'react';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { VEHICLES } from '../lib/format';

const CAPACITIES = [2, 3, 5, 7, 10];

export default function RiderCapability() {
  const { user, updateProfile } = useAuth();
  const fleetManagesVehicle = Boolean(user.fleet && user.fleetVehicle && user.fleetStatus === 'active');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({
    vehicleType: user.vehicleType || 'motorcycle',
    carrierCapacityKg: user.carrierCapacityKg ?? 5,
    hasInsulatedBox: Boolean(user.hasInsulatedBox),
    hasPhoneMount: Boolean(user.hasPhoneMount),
  });

  const save = async (next) => {
    const merged = { ...form, ...next };
    setForm(merged);
    setBusy(true);
    setMessage('');
    try {
      await updateProfile(next);
      setMessage('Carrier settings saved.');
    } catch (err) {
      setMessage(errorMessage(err, 'Could not save your carrier settings.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-900">Your carrier</p>
          <p className="text-xs text-slate-500">Only parcels your bike can carry show up in the feed.</p>
        </div>
        {form.hasInsulatedBox && <span className="pill bg-emerald-50 text-emerald-700">Insulated</span>}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="cap-vehicle">
            Vehicle
          </label>
          <select
            id="cap-vehicle"
            value={form.vehicleType}
            onChange={(event) => save({ vehicleType: event.target.value })}
            className="input py-2"
            disabled={busy || fleetManagesVehicle}
          >
            {['motorcycle', 'scooter', 'bicycle'].map((id) => (
              <option key={id} value={id}>
                {VEHICLES[id]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="cap-weight">
            Can carry
          </label>
          <select
            id="cap-weight"
            value={form.carrierCapacityKg}
            onChange={(event) => save({ carrierCapacityKg: Number(event.target.value) })}
            className="input py-2"
            disabled={busy || fleetManagesVehicle}
          >
            {CAPACITIES.map((kg) => (
              <option key={kg} value={kg}>
                up to {kg} kg
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={form.hasInsulatedBox}
            onChange={(event) => save({ hasInsulatedBox: event.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-emerald-600"
            disabled={busy || fleetManagesVehicle}
          />
          Insulated delivery box (food and medicine)
        </label>
        <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={form.hasPhoneMount}
            onChange={(event) => save({ hasPhoneMount: event.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-emerald-600"
            disabled={busy}
          />
          Phone mount for navigation
        </label>
      </div>

      {fleetManagesVehicle && (
        <p className="mt-3 text-xs text-slate-500">
          Your fleet manager controls the assigned bike and its capacity.
        </p>
      )}
      {message && <p className="mt-3 text-xs text-emerald-700">{message}</p>}
    </div>
  );
}
