import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { Notice } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { VEHICLES } from '../lib/format';

export default function FleetInvitation() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { establishSession } = useAuth();
  const [invitation, setInvitation] = useState(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get(`/fleet/invitations/${token}`)
      .then(({ data }) => {
        if (active) setInvitation(data.invitation);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err, 'This rider invitation is unavailable.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  const submit = async (event) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/fleet/invitations/${token}/accept`, { password });
      establishSession(data);
      navigate('/rider', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not accept this invitation.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-10">
      <div className="card space-y-5 p-7">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Rider invitation</p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">Set up your rider account</h1>
          {loading && <p className="mt-2 text-sm text-slate-500">Checking invitation…</p>}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {invitation && (
          <>
            <div className="rounded-2xl bg-slate-50 p-4 text-sm">
              <p><span className="font-semibold">Fleet:</span> {invitation.fleetName}</p>
              <p className="mt-1"><span className="font-semibold">Rider:</span> {invitation.riderName}</p>
              <p className="mt-1"><span className="font-semibold">Email:</span> {invitation.email}</p>
              <p className="mt-1"><span className="font-semibold">Bike:</span> {invitation.vehicle?.label} · {VEHICLES[invitation.vehicle?.vehicleType]}</p>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <label className="block">
                <span className="label">Create a password</span>
                <input type="password" autoComplete="new-password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} className="input" required />
                <span className="mt-1 block text-xs text-slate-500">Use at least 12 characters. Keep it private.</span>
              </label>
              <label className="block">
                <span className="label">Confirm password</span>
                <input type="password" autoComplete="new-password" minLength={12} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="input" required />
              </label>
              <button type="submit" className="btn-primary w-full" disabled={busy || loading}>
                {busy ? 'Setting up account…' : 'Accept invitation and continue'}
              </button>
            </form>
          </>
        )}
        {!invitation && !loading && (
          <p className="text-sm text-slate-600">
            Ask your fleet manager for a new link. <Link to="/login" className="font-semibold text-emerald-700">Sign in</Link> if you already have an account.
          </p>
        )}
      </div>
    </div>
  );
}
