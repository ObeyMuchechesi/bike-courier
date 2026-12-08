import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { money } from '../lib/format';

const roles = [
  {
    id: 'client',
    title: 'I need deliveries',
    body: 'Post jobs free and pick from rider bids.',
    icon: '📦',
  },
  {
    id: 'rider',
    title: 'I ride & earn',
    body: 'Bid on nearby jobs using a prepaid wallet.',
    icon: '🛵',
  },
  {
    id: 'fleet_owner',
    title: 'I manage a fleet',
    body: 'Manage bikes, onboard riders and monitor team deliveries.',
    icon: '🏍️',
  },
];

export default function Register() {
  const { register, fees } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRole = ['rider', 'fleet_owner'].includes(searchParams.get('role'))
    ? searchParams.get('role')
    : 'client';

  const [form, setForm] = useState({
    role: initialRole,
    name: '',
    email: '',
    phone: '',
    password: '',
    fleetName: '',
    vehicleType: 'motorcycle',
    carrierCapacityKg: 5,
    hasInsulatedBox: false,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await register(form);
      navigate(form.role === 'rider' ? '/rider' : form.role === 'fleet_owner' ? '/fleet' : '/client');
    } catch (err) {
      setError(errorMessage(err, 'Could not create the account.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl py-6">
      <div className="text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">Join BikeCourier</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Create your account</h1>
        <p className="mt-2 text-sm text-slate-600">
          {form.role === 'rider'
            ? `Riders get ${money(fees?.signupBonus ?? 1)} in welcome credit to cover their first bids.`
            : 'Posting a delivery is free — you only pay the rider you choose.'}
        </p>
      </div>

      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {roles.map((role) => {
          const active = form.role === role.id;
          return (
            <button
              key={role.id}
              type="button"
              onClick={() => setForm({ ...form, role: role.id })}
              className={`rounded-2xl p-5 text-left ring-1 transition ${
                active
                  ? 'bg-emerald-50 ring-2 ring-emerald-500'
                  : 'bg-white ring-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="text-2xl">{role.icon}</span>
              <p className="mt-2 font-semibold text-slate-900">{role.title}</p>
              <p className="mt-1 text-xs text-slate-600">{role.body}</p>
            </button>
          );
        })}
      </div>

      <form onSubmit={submit} className="card mt-6 p-7">
        {error && (
          <div className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200">
            {error}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="name">
              Full name
            </label>
            <input
              id="name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              className="input"
              placeholder="Tariro Moyo"
              required
            />
          </div>

          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              className="input"
              placeholder="you@example.com"
              required
            />
          </div>

          <div>
            <label className="label" htmlFor="phone">
              Phone {form.role === 'rider' ? '' : '(optional)'}
            </label>
            <input
              id="phone"
              value={form.phone}
              onChange={(event) => setForm({ ...form, phone: event.target.value })}
              className="input"
              placeholder="0771234567"
              required={form.role === 'rider'}
            />
          </div>

          {form.role === 'rider' && (
            <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="vehicle">
                  What do you ride?
                </label>
                <select
                  id="vehicle"
                  value={form.vehicleType}
                  onChange={(event) => setForm({ ...form, vehicleType: event.target.value })}
                  className="input"
                >
                  <option value="motorcycle">Motorbike</option>
                  <option value="scooter">Scooter</option>
                  <option value="bicycle">Bicycle</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="capacity">
                  How much can you carry?
                </label>
                <select
                  id="capacity"
                  value={form.carrierCapacityKg}
                  onChange={(event) => setForm({ ...form, carrierCapacityKg: Number(event.target.value) })}
                  className="input"
                >
                  {[2, 3, 5, 7, 10].map((kg) => (
                    <option key={kg} value={kg}>
                      up to {kg} kg
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={form.hasInsulatedBox}
                  onChange={(event) => setForm({ ...form, hasInsulatedBox: event.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                I have an insulated delivery box for food and medicine
              </label>
            </div>
          )}

          {form.role === 'fleet_owner' && (
            <div className="sm:col-span-2">
              <label className="label" htmlFor="fleet-name">
                Fleet or business name
              </label>
              <input
                id="fleet-name"
                value={form.fleetName}
                onChange={(event) => setForm({ ...form, fleetName: event.target.value })}
                className="input"
                maxLength={120}
                required
              />
              <p className="mt-1 text-xs text-slate-500">
                You can add bikes and invite riders after setting up your account.
              </p>
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              className="input"
              placeholder="At least 8 characters"
              minLength={8}
              required
            />
          </div>
        </div>

        <button type="submit" disabled={busy} className="btn-primary mt-6 w-full">
          {busy
            ? 'Creating account…'
            : form.role === 'rider'
              ? 'Create rider account'
              : form.role === 'fleet_owner'
                ? 'Create fleet account'
                : 'Create sender account'}
        </button>

        <p className="mt-4 text-center text-sm text-slate-600">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-emerald-700 hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </div>
  );
}
