import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { Badge, Loader, Modal, Notice, PageHeader, StatCard } from '../components/ui';
import { date, money, statusLabel, statusTone } from '../lib/format';

export default function Admin() {
  const [tab, setTab] = useState('users');
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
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
      const [statsRes, usersRes, deliveriesRes] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/admin/users'),
        api.get('/admin/deliveries'),
      ]);
      setStats(statsRes.data);
      setUsers(usersRes.data.users || []);
      setDeliveries(deliveriesRes.data.deliveries || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the console.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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

  const cancelDelivery = async (job) => {
    if (!window.confirm(`Cancel “${job.title}”?`)) return;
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

      <div className="flex gap-2">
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
      ) : (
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
