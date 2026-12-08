import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import DeliveryPhoto from '../components/DeliveryPhoto';
import { Badge, Loader, Modal, Notice, PageHeader, StatCard } from '../components/ui';
import { date, dateTime, money, statusLabel, statusTone, VEHICLES } from '../lib/format';

export default function Admin() {
  const [tab, setTab] = useState('users');
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [pricing, setPricing] = useState(null);
  const [sos, setSos] = useState([]);
  const [riderVerifications, setRiderVerifications] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [creditTarget, setCreditTarget] = useState(null);
  const [credit, setCredit] = useState({ amount: '5', note: '' });
  const [creditBusy, setCreditBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      const [statsRes, usersRes, deliveriesRes, sosRes, pricingRes, verificationRes] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/admin/users'),
        api.get('/admin/deliveries'),
        api.get('/safety/sos'),
        api.get('/admin/pricing'),
        api.get('/admin/rider-verifications'),
      ]);
      setStats(statsRes.data);
      setUsers(usersRes.data.users || []);
      setDeliveries(deliveriesRes.data.deliveries || []);
      setSos(sosRes.data.events || []);
      setPricing(pricingRes.data.pricing);
      setRiderVerifications(verificationRes.data.riders || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the console.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const savePricing = async (event) => {
    event.preventDefault();
    setBusyId('pricing');
    setError('');
    setNotice('');
    try {
      const { data } = await api.put('/admin/pricing', pricing);
      setPricing(data.pricing);
      setNotice('Starting fares and urgency surcharges saved.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save pricing.'));
    } finally {
      setBusyId('');
    }
  };

  const updateFareBand = (index, amount) =>
    setPricing((current) => ({
      ...current,
      fareBands: current.fareBands.map((band, bandIndex) =>
        bandIndex === index ? { ...band, amount } : band
      ),
    }));

  const updateUrgencySurcharge = (level, amount) =>
    setPricing((current) => ({
      ...current,
      urgencySurcharges: { ...current.urgencySurcharges, [level]: amount },
    }));

  const toggleBlock = async (account) => {
    setBusyId(account._id);
    setError('');
    try {
      await api.patch(`/admin/users/${account._id}`, { isBlocked: !account.isBlocked });
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update that account.'));
    } finally {
      setBusyId('');
    }
  };

  const submitCredit = async (event) => {
    event.preventDefault();
    setCreditBusy(true);
    setError('');
    try {
      await api.post(`/admin/users/${creditTarget._id}/credit`, {
        amount: Number(credit.amount),
        note: credit.note,
      });
      setNotice(`${money(Math.abs(Number(credit.amount)))} ${Number(credit.amount) > 0 ? 'credited to' : 'debited from'} ${creditTarget.name}.`);
      setCreditTarget(null);
      setCredit({ amount: '5', note: '' });
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not adjust that wallet.'));
    } finally {
      setCreditBusy(false);
    }
  };

  const toggleSos = async (event) => {
    setBusyId(event._id);
    setError('');
    try {
      await api.patch(`/safety/sos/${event._id}`, {
        status: event.status === 'open' ? 'handled' : 'open',
      });
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update that SOS.'));
    } finally {
      setBusyId('');
    }
  };

  const reviewRider = async (rider, status) => {
    let reason = '';
    if (status === 'rejected') {
      reason = window.prompt(`Why are you rejecting ${rider.name}'s verification?`, '') || '';
      if (reason.trim().length < 3) return;
    } else if (!window.confirm(`Approve ${rider.name} as a verified rider?`)) {
      return;
    }

    setBusyId(rider._id);
    setError('');
    setNotice('');
    try {
      await api.patch(`/admin/rider-verifications/${rider._id}`, { status, reason });
      setNotice(status === 'verified' ? `${rider.name} is now verified.` : `${rider.name}'s application was returned for correction.`);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update rider verification.'));
    } finally {
      setBusyId('');
    }
  };

  const cancelDelivery = async (job) => {    if (!window.confirm(`Cancel “${job.title}”?`)) return;
    setBusyId(job._id);
    try {
      await api.post(`/admin/deliveries/${job._id}/cancel`);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not cancel that delivery.'));
    } finally {
      setBusyId('');
    }
  };

  if (loading) return <Loader label="Loading console…" />;

  const filteredUsers = users.filter((account) => {
    const term = query.trim().toLowerCase();
    if (!term) return true;
    return [account.name, account.email, account.phone, account.role]
      .filter(Boolean)
      .some((value) => value.toLowerCase().includes(term));
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin"
        title="Operations console"
        description="Monitor the marketplace, adjust wallets and step in when a delivery goes wrong."
        action={
          <button type="button" onClick={load} className="btn-ghost">
            Refresh
          </button>
        }
      />

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {stats && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Open jobs" value={stats.openJobs} tone="emerald" hint="Taking bids right now" />
          <StatCard label="Clients" value={stats.clients} />
          <StatCard label="Riders" value={stats.riders} />
          <StatCard label="Deliveries" value={stats.deliveries} hint={`${stats.bids} bids placed`} />
          <StatCard label="Fee revenue" value={money(stats.feeRevenue)} hint="Bid + unlock fees" />
          <StatCard label="Wallet float" value={money(stats.walletFloat)} hint="Held across rider wallets" />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            tab === 'users' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'
          }`}
        >
          Users ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('deliveries')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            tab === 'deliveries' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'
          }`}
        >
          Deliveries ({deliveries.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('rider-verification')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            tab === 'rider-verification' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'
          }`}
        >
          Rider verification ({riderVerifications.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('pricing')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            tab === 'pricing' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'
          }`}
        >
          Pricing
        </button>
        <button
          type="button"
          onClick={() => setTab('sos')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            tab === 'sos' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-300'
          }`}
        >
          SOS ({sos.filter((event) => event.status === 'open').length})
        </button>
      </div>

      {tab === 'users' ? (
        <div className="card overflow-hidden">
          <div className="border-b border-slate-100 p-4">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="input max-w-sm"
              placeholder="Search name, email, phone or role"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-head px-4 py-3">Account</th>
                  <th className="table-head px-4 py-3">Role</th>
                  <th className="table-head px-4 py-3">Phone</th>
                  <th className="table-head px-4 py-3">Wallet</th>
                  <th className="table-head px-4 py-3">Joined</th>
                  <th className="table-head px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((account) => (
                  <tr key={account._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{account.name}</p>
                      <p className="text-xs text-slate-500">{account.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={account.role === 'admin' ? 'indigo' : account.role === 'rider' ? 'emerald' : 'slate'}>
                        {account.role}
                      </Badge>
                      {account.isBlocked && <span className="ml-2 text-xs font-semibold text-rose-600">blocked</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{account.phone || '—'}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{money(account.balance)}</td>
                    <td className="px-4 py-3 text-slate-500">{date(account.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCreditTarget(account);
                            setCredit({ amount: '5', note: '' });
                          }}
                          className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                        >
                          Adjust wallet
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleBlock(account)}
                          disabled={busyId === account._id || account.role === 'admin'}
                          className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                        >
                          {account.isBlocked ? 'Unblock' : 'Block'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                      No accounts match that search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'deliveries' ? (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-head px-4 py-3">Delivery</th>
                  <th className="table-head px-4 py-3">Client</th>
                  <th className="table-head px-4 py-3">Rider</th>
                  <th className="table-head px-4 py-3">Status</th>
                  <th className="table-head px-4 py-3">Bids</th>
                  <th className="table-head px-4 py-3">Created</th>
                  <th className="table-head px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deliveries.map((job) => (
                  <tr key={job._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/deliveries/${job._id}`} className="font-medium text-slate-900 hover:underline">
                        {job.title}
                      </Link>
                      <p className="text-xs text-slate-500">{job.pickup?.area} → {job.dropoff?.area}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{job.client?.name || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{job.assignedRider?.name || '—'}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone[job.status]}>{statusLabel[job.status] || job.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{job.bidCount}</td>
                    <td className="px-4 py-3 text-slate-500">{date(job.createdAt)}</td>
                    <td className="px-4 py-3 text-right">
                      {!['delivered', 'cancelled'].includes(job.status) && (
                        <button
                          type="button"
                          onClick={() => cancelDelivery(job)}
                          disabled={busyId === job._id}
                          className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {deliveries.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                      No deliveries yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'rider-verification' ? (
        <div className="space-y-4">
          {riderVerifications.length === 0 ? (
            <div className="card p-6 text-sm text-slate-600">No rider verification requests are waiting.</div>
          ) : (
            riderVerifications.map((rider) => (
              <section key={rider._id} className="card space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{rider.name}</h2>
                    <p className="text-sm text-slate-600">{rider.phone} · {rider.email}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {VEHICLES[rider.vehicleType] || 'Bike'} · submitted {dateTime(rider.submittedAt)}
                    </p>
                  </div>
                  <Badge tone="amber">Pending review</Badge>
                </div>
                <dl className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs text-slate-500">National ID (private)</dt><dd className="font-semibold text-slate-900">{rider.idNumber}</dd></div>
                  <div><dt className="text-xs text-slate-500">Bike registration</dt><dd className="font-semibold text-slate-900">{rider.vehicleRegistration || 'Not applicable'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Bike details</dt><dd className="font-semibold text-slate-900">{rider.bikeDetails || '—'}</dd></div>
                  <div><dt className="text-xs text-slate-500">Features</dt><dd className="font-semibold text-slate-900">{rider.bikeFeatures.join(', ') || '—'}</dd></div>
                </dl>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="label">Rider photo</p>
                    <DeliveryPhoto id={rider.profilePhoto} alt={`${rider.name} rider verification photo`} />
                  </div>
                  {rider.bikePhoto && (
                    <div>
                      <p className="label">Bike photo</p>
                      <DeliveryPhoto id={rider.bikePhoto} alt={`${rider.name} bike verification photo`} />
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => reviewRider(rider, 'rejected')}
                    disabled={busyId === rider._id}
                    className="btn-ghost"
                  >
                    Request correction
                  </button>
                  <button
                    type="button"
                    onClick={() => reviewRider(rider, 'verified')}
                    disabled={busyId === rider._id}
                    className="btn-primary"
                  >
                    {busyId === rider._id ? 'Saving…' : 'Approve rider'}
                  </button>
                </div>
              </section>
            ))
          )}
        </div>
      ) : tab === 'pricing' ? (
        <form onSubmit={savePricing} className="space-y-5">
          <section className="card space-y-4 p-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">Distance-based starting fares</h2>
              <p className="mt-1 text-sm text-slate-600">
                Prices apply to route distance; each upper bound is included. Orders over 30 km add the configured
                extra-kilometre rate.
              </p>
            </div>
            {!pricing ? (
              <p className="text-sm text-slate-500">Pricing settings are unavailable.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {pricing.fareBands.map((band, index) => {
                  const minKm = index === 0 ? 0 : pricing.fareBands[index - 1].maxKm;
                  return (
                    <label key={band.maxKm} className="rounded-xl bg-slate-50 p-3">
                      <span className="label">{index === 0 ? `${minKm}-${band.maxKm}` : `>${minKm}-${band.maxKm}`} km · USD</span>
                      <input
                        type="number"
                        min="0.01"
                        max="10000"
                        step="0.01"
                        value={band.amount}
                        onChange={(event) => updateFareBand(index, event.target.value)}
                        className="input"
                        required
                      />
                    </label>
                  );
                })}
                <label className="rounded-xl bg-slate-50 p-3">
                  <span className="label">Each started km over 30 · USD</span>
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    step="0.01"
                    value={pricing.over30KmPerKm}
                    onChange={(event) =>
                      setPricing((current) => ({ ...current, over30KmPerKm: event.target.value }))
                    }
                    className="input"
                    required
                  />
                </label>
              </div>
            )}
          </section>

          <section className="card space-y-4 p-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">Urgency surcharges</h2>
              <p className="mt-1 text-sm text-slate-600">Applied as a percentage of the distance fare.</p>
            </div>
            {pricing && (
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ['standard', 'Standard'],
                  ['urgent', 'Urgent'],
                  ['express', 'Express'],
                ].map(([level, label]) => (
                  <label key={level} className="rounded-xl bg-slate-50 p-3">
                    <span className="label">{label} · %</span>
                    <input
                      type="number"
                      min="0"
                      max="500"
                      step="0.01"
                      value={pricing.urgencySurcharges[level]}
                      onChange={(event) => updateUrgencySurcharge(level, event.target.value)}
                      className="input"
                      required
                    />
                  </label>
                ))}
              </div>
            )}
          </section>

          <div className="flex justify-end">
            <button type="submit" disabled={!pricing || busyId === 'pricing'} className="btn-primary">
              {busyId === 'pricing' ? 'Saving…' : 'Save pricing'}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          {sos.length === 0 && (
            <div className="card p-6 text-sm text-slate-600">No safety alerts have been raised.</div>
          )}
          {sos.map((event) => (
            <div key={event._id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{event.rider?.name || 'Rider'}</p>
                  <p className="text-xs text-slate-500">
                    {event.rider?.phone || 'No phone'} · {dateTime(event.at)}
                  </p>
                  {event.delivery && (
                    <p className="mt-1 text-sm text-slate-700">
                      {event.delivery.title} · {statusLabel[event.delivery.status] || event.delivery.status}
                    </p>
                  )}
                  {event.note && <p className="mt-1 text-sm text-slate-600">“{event.note}”</p>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={event.status === 'open' ? 'rose' : 'emerald'}>{event.status}</Badge>
                  <button
                    type="button"
                    onClick={() => toggleSos(event)}
                    disabled={busyId === event._id}
                    className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                  >
                    {event.status === 'open' ? 'Mark handled' : 'Reopen'}
                  </button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                {event.location ? (
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${event.location.lat}&mlon=${event.location.lng}#map=17/${event.location.lat}/${event.location.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-emerald-700 hover:underline"
                  >
                    Open last location
                  </a>
                ) : (
                  <span className="text-slate-500">No location shared</span>
                )}
                {event.rider?.phone && (
                  <a href={`tel:${event.rider.phone}`} className="font-semibold text-emerald-700 hover:underline">
                    Call rider
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(creditTarget)}
        title={`Adjust wallet — ${creditTarget?.name || ''}`}
        description="Positive adds credit, negative removes it. Every adjustment is logged as a transaction."
        onClose={() => setCreditTarget(null)}
      >
        <form onSubmit={submitCredit} className="space-y-4">
          <div>
            <label className="label" htmlFor="credit-amount">
              Amount (USD)
            </label>
            <input
              id="credit-amount"
              type="number"
              step="0.01"
              value={credit.amount}
              onChange={(event) => setCredit({ ...credit, amount: event.target.value })}
              className="input"
              required
            />
            <p className="mt-1 text-xs text-slate-500">
              Current balance {money(creditTarget?.balance || 0)}.
            </p>
          </div>
          <div>
            <label className="label" htmlFor="credit-note">
              Note
            </label>
            <input
              id="credit-note"
              value={credit.note}
              onChange={(event) => setCredit({ ...credit, note: event.target.value })}
              className="input"
              placeholder="EcoCash payment received"
            />
          </div>
          <button type="submit" disabled={creditBusy} className="btn-primary w-full">
            {creditBusy ? 'Saving…' : 'Apply adjustment'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
