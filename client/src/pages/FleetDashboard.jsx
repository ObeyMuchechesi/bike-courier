import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { Badge, Loader, Notice, PageHeader, StatCard } from '../components/ui';
import { dateTime, money, statusLabel, statusTone, VEHICLES } from '../lib/format';

const emptyBike = {
  label: '',
  registration: '',
  vehicleType: 'motorcycle',
  carrierCapacityKg: '5',
  hasInsulatedBox: false,
};

const emptyInvite = { name: '', email: '', phone: '', vehicleId: '' };

export default function FleetDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [bike, setBike] = useState(emptyBike);
  const [invite, setInvite] = useState(emptyInvite);
  const [inviteUrl, setInviteUrl] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const { data: result } = await api.get('/fleet/dashboard');
      setData(result);
    } catch (err) {
      setError(errorMessage(err, 'Could not load fleet activity.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const availableBikes = useMemo(
    () => (data?.vehicles || []).filter((vehicle) => vehicle.isActive && !vehicle.assignedRider),
    [data?.vehicles]
  );

  const addBike = async (event) => {
    event.preventDefault();
    setBusy('bike');
    setError('');
    setNotice('');
    try {
      await api.post('/fleet/bikes', {
        ...bike,
        carrierCapacityKg: Number(bike.carrierCapacityKg),
      });
      setBike(emptyBike);
      setNotice('Bike added to your fleet.');
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not add that bike.'));
    } finally {
      setBusy('');
    }
  };

  const inviteRider = async (event) => {
    event.preventDefault();
    setBusy('invite');
    setError('');
    setNotice('');
    setInviteUrl('');
    try {
      const { data: result } = await api.post('/fleet/invitations', invite);
      setInviteUrl(new URL(result.invitation.inviteUrl, window.location.origin).toString());
      setInvite(emptyInvite);
      setNotice('Invitation created. Copy the private link and share it with the rider.');
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not create that rider invitation.'));
    } finally {
      setBusy('');
    }
  };

  const removeRider = async (rider) => {
    if (!window.confirm(`Deactivate ${rider.name}? Their account and ride history will be preserved.`)) return;
    setBusy(rider._id);
    setError('');
    setNotice('');
    try {
      await api.patch(`/fleet/riders/${rider._id}`, { active: false });
      setNotice(`${rider.name} was deactivated. Historical activity remains in your fleet records.`);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not deactivate that rider.'));
    } finally {
      setBusy('');
    }
  };

  const deactivateBike = async (vehicle) => {
    if (!window.confirm(`Deactivate ${vehicle.label}?`)) return;
    setBusy(vehicle._id);
    setError('');
    try {
      await api.delete(`/fleet/bikes/${vehicle._id}`);
      setNotice(`${vehicle.label} was deactivated.`);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not deactivate that bike.'));
    } finally {
      setBusy('');
    }
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setNotice('Invitation link copied.');
    } catch (err) {
      setError('Could not access the clipboard. Select and copy the invitation link manually.');
    }
  };

  if (loading) return <Loader label="Loading fleet dashboard…" />;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Fleet operations"
        title={data?.fleet?.name || 'Your fleet'}
        description="Manage your bikes and rider access, then monitor delivery activity across your team."
        action={<button type="button" onClick={load} className="btn-ghost">Refresh</button>}
      />
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active riders" value={data?.stats.activeRiders || 0} hint={`${data?.stats.totalRiders || 0} accounts`} tone="emerald" />
        <StatCard label="Bikes" value={data?.stats.activeBikes || 0} hint={`${data?.stats.totalBikes || 0} registered`} />
        <StatCard label="Active deliveries" value={data?.stats.activeDeliveries || 0} hint="Assigned or in progress" />
        <StatCard label="Completed deliveries" value={data?.stats.completed || 0} hint={`Gross fare ${money(data?.stats.grossFare || 0)}`} />
      </div>

      {inviteUrl && (
        <section className="card space-y-3 border border-emerald-200 p-5">
          <div>
            <h2 className="font-bold text-slate-900">Rider setup link</h2>
            <p className="mt-1 text-sm text-slate-600">This one-time link expires after 7 days. The rider creates their own password.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input aria-label="Rider invitation link" readOnly value={inviteUrl} className="input min-w-0" />
            <button type="button" onClick={copyInvite} className="btn-primary shrink-0">Copy link</button>
          </div>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <form onSubmit={addBike} className="card space-y-4 p-5">
          <div>
            <h2 className="font-bold text-slate-900">Add a bike</h2>
            <p className="mt-1 text-xs text-slate-500">Register each bike separately so it can be assigned to a rider.</p>
          </div>
          <label className="block">
            <span className="label">Bike name or model</span>
            <input className="input" value={bike.label} maxLength={80} onChange={(event) => setBike({ ...bike, label: event.target.value })} required />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className="label">Registration (optional)</span>
              <input className="input" value={bike.registration} maxLength={30} onChange={(event) => setBike({ ...bike, registration: event.target.value })} />
            </label>
            <label>
              <span className="label">Vehicle</span>
              <select className="input" value={bike.vehicleType} onChange={(event) => setBike({ ...bike, vehicleType: event.target.value })}>
                {Object.entries(VEHICLES).filter(([key]) => key !== 'bike').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-2">
            <label>
              <span className="label">Carrier capacity (kg)</span>
              <input className="input" type="number" min="1" max="10" step="0.5" value={bike.carrierCapacityKg} onChange={(event) => setBike({ ...bike, carrierCapacityKg: event.target.value })} required />
            </label>
            <label className="flex items-center gap-2 pb-3 text-sm text-slate-700">
              <input type="checkbox" checked={bike.hasInsulatedBox} onChange={(event) => setBike({ ...bike, hasInsulatedBox: event.target.checked })} />
              Insulated delivery box
            </label>
          </div>
          <button type="submit" className="btn-primary w-full" disabled={busy === 'bike'}>{busy === 'bike' ? 'Adding…' : 'Add bike'}</button>
        </form>

        <form onSubmit={inviteRider} className="card space-y-4 p-5">
          <div>
            <h2 className="font-bold text-slate-900">Invite a rider</h2>
            <p className="mt-1 text-xs text-slate-500">Riders get their own account and set a private password from the invitation link.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className="label">Rider name</span>
              <input className="input" value={invite.name} maxLength={80} onChange={(event) => setInvite({ ...invite, name: event.target.value })} required />
            </label>
            <label>
              <span className="label">Email</span>
              <input className="input" type="email" value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} required />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className="label">Phone</span>
              <input className="input" type="tel" value={invite.phone} onChange={(event) => setInvite({ ...invite, phone: event.target.value })} required />
            </label>
            <label>
              <span className="label">Assign bike</span>
              <select className="input" value={invite.vehicleId} onChange={(event) => setInvite({ ...invite, vehicleId: event.target.value })} required>
                <option value="">Select an available bike</option>
                {availableBikes.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.label}{vehicle.registration ? ` · ${vehicle.registration}` : ''}</option>)}
              </select>
            </label>
          </div>
          <button type="submit" className="btn-primary w-full" disabled={busy === 'invite' || availableBikes.length === 0}>
            {busy === 'invite' ? 'Creating link…' : availableBikes.length ? 'Create rider invitation' : 'Add a bike before inviting'}
          </button>
        </form>
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-slate-100 p-5">
          <h2 className="font-bold text-slate-900">Rider activity</h2>
          <p className="mt-1 text-xs text-slate-500">Completed and active deliveries assigned to this fleet.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50"><tr>
              <th className="table-head px-4 py-3">Rider</th>
              <th className="table-head px-4 py-3">Bike</th>
              <th className="table-head px-4 py-3">Deliveries</th>
              <th className="table-head px-4 py-3">Active</th>
              <th className="table-head px-4 py-3">Gross fare</th>
              <th className="table-head px-4 py-3">Access</th>
              <th className="table-head px-4 py-3" />
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.riders || []).map((rider) => (
                <tr key={rider._id}>
                  <td className="px-4 py-3"><p className="font-semibold">{rider.name}</p><p className="text-xs text-slate-500">{rider.email}</p></td>
                  <td className="px-4 py-3">{rider.fleetVehicle?.label || 'Unassigned'}</td>
                  <td className="px-4 py-3">{rider.activity?.completed || 0} / {rider.activity?.deliveries || 0}</td>
                  <td className="px-4 py-3">{rider.activity?.active || 0}</td>
                  <td className="px-4 py-3">{money(rider.activity?.grossFare || 0)}</td>
                  <td className="px-4 py-3"><Badge tone={rider.fleetStatus === 'active' ? 'emerald' : 'slate'}>{rider.fleetStatus}</Badge></td>
                  <td className="px-4 py-3 text-right">
                    {rider.fleetStatus === 'active' && (
                      <button type="button" onClick={() => removeRider(rider)} disabled={busy === rider._id} className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 disabled:opacity-50">
                        Deactivate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {(!data?.riders?.length) && <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Invite a rider to start tracking fleet activity.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="border-b border-slate-100 p-5"><h2 className="font-bold text-slate-900">Fleet bikes</h2></div>
          <ul className="divide-y divide-slate-100">
            {(data?.vehicles || []).map((vehicle) => (
              <li key={vehicle._id} className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-semibold text-slate-900">{vehicle.label}{vehicle.registration ? ` · ${vehicle.registration}` : ''}</p>
                  <p className="mt-1 text-xs text-slate-500">{VEHICLES[vehicle.vehicleType]} · {vehicle.carrierCapacityKg} kg {vehicle.hasInsulatedBox ? '· insulated box' : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={vehicle.isActive ? vehicle.assignedRider ? 'indigo' : 'emerald' : 'slate'}>{vehicle.isActive ? vehicle.assignedRider ? 'Assigned' : 'Available' : 'Inactive'}</Badge>
                  {vehicle.isActive && <button type="button" onClick={() => deactivateBike(vehicle)} disabled={busy === vehicle._id} className="text-xs font-semibold text-rose-700">Deactivate</button>}
                </div>
              </li>
            ))}
            {!data?.vehicles?.length && <li className="p-5 text-sm text-slate-500">No bikes registered yet.</li>}
          </ul>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-slate-100 p-5"><h2 className="font-bold text-slate-900">Recent deliveries</h2></div>
          <ul className="divide-y divide-slate-100">
            {(data?.recentDeliveries || []).map((delivery) => (
              <li key={delivery._id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{delivery.title}</p>
                  <p className="mt-1 text-xs text-slate-500">{delivery.riderName} · {dateTime(delivery.updatedAt)}</p>
                </div>
                <div className="shrink-0 text-right">
                  <Badge tone={statusTone[delivery.status]}>{statusLabel[delivery.status] || delivery.status}</Badge>
                  {delivery.finalAmount != null && <p className="mt-1 text-xs font-semibold">{money(delivery.finalAmount)}</p>}
                </div>
              </li>
            ))}
            {!data?.recentDeliveries?.length && <li className="p-5 text-sm text-slate-500">Assigned deliveries will appear here.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
