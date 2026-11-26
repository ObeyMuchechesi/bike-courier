import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const account = await login(form.email, form.password);
      navigate(account?.role === 'rider' ? '/rider' : account?.role === 'client' ? '/client' : '/dashboard');
    } catch (err) {
      setError(errorMessage(err, 'Could not sign in.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-10 py-8 lg:grid-cols-[1fr_420px] lg:items-center">
      <div className="hidden lg:block">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600">Welcome back</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight text-slate-900">
          The next delivery is already bidding.
        </h1>
        <p className="mt-4 max-w-md text-slate-600">
          Sign in to post deliveries, review rider offers and keep your wallet topped up.
        </p>
        <figure className="relative mt-8 overflow-hidden rounded-2xl ring-1 ring-slate-900/10">
          <img
            src="/photos/courier-bids-phone.png"
            alt="Rider checking delivery bids on a phone"
            className="h-64 w-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/10 to-transparent" />
          <figcaption className="absolute inset-x-0 bottom-0 p-5 text-sm font-semibold text-white">
            Live jobs, fair bids, one wallet.
          </figcaption>
        </figure>
      </div>

      <form onSubmit={submit} className="card p-7">
        <h2 className="text-xl font-bold text-slate-900">Sign in</h2>
        <p className="mt-1 text-sm text-slate-600">Use the email you registered with.</p>

        {error && (
          <div className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700 ring-1 ring-rose-200">
            {error}
          </div>
        )}

        <div className="mt-5 space-y-4">
          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              className="input"
              placeholder="you@example.com"
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              className="input"
              placeholder="••••••••"
              required
            />
          </div>
        </div>

        <button type="submit" disabled={busy} className="btn-primary mt-6 w-full">
          {busy ? 'Signing in…' : 'Sign in'}
        </button>

        <p className="mt-4 text-center text-sm text-slate-600">
          No account?{' '}
          <Link to="/register" className="font-semibold text-emerald-700 hover:underline">
            Create one
          </Link>
        </p>
      </form>
    </div>
  );
}
