import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { Badge, Loader, Notice, PageHeader, StatCard } from '../components/ui';
import { dateTime, money, statusLabel, statusTone } from '../lib/format';

export default function SuperAdmin() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      const { data } = await api.get('/admin/overview');
      setOverview(data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load system-wide operations.'));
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

  if (loading) return <Loader label="Loading system overview…" />;

  const kpis = overview?.kpis || {};
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Super administrator"
        title="System overview"
        description="Live marketplace health, fleet activity, delivery progress and recent account events."
        action={
          <div className="flex gap-2">
            <button type="button" onClick={load} className="btn-ghost">Refresh</button>
            <Link to="/admin" className="btn-primary">Operations console</Link>
          </div>
        }
      />
      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Open deliveries" value={kpis.openDeliveries || 0} tone="emerald" hint={`${kpis.activeDeliveries || 0} assigned or in progress`} />
        <StatCard label="Completed deliveries" value={kpis.completedDeliveries || 0} hint={`${kpis.cancelledDeliveries || 0} cancelled`} />
        <StatCard label="Gross completed fares" value={money(kpis.grossDeliveredFare || 0)} />
        <StatCard label="Marketplace fee revenue" value={money(kpis.feeRevenue || 0)} hint="Bid, address and commission fees" />
        <StatCard label="Clients" value={kpis.clients || 0} />
        <StatCard label="Riders" value={kpis.riders || 0} hint={`${kpis.activeRiders || 0} currently available`} />
        <StatCard label="Fleet operators" value={kpis.fleetOwners || 0} hint={`${kpis.fleets || 0} registered fleets`} />
        <StatCard label="Total deliveries" value={kpis.deliveries || 0} />
        <StatCard label="Offers placed" value={kpis.bids || 0} />
        <StatCard label="Wallet balances" value={money(kpis.walletFloat || 0)} hint="Combined account balances" />
        <StatCard label="Open SOS alerts" value={kpis.openSos || 0} tone={kpis.openSos ? 'rose' : 'slate'} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard label="New accounts · 7 days" value={kpis.newUsers7d || 0} />
        <StatCard label="New deliveries · 7 days" value={kpis.newDeliveries7d || 0} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 p-5">
            <div><h2 className="font-bold text-slate-900">Delivery activity</h2><p className="mt-1 text-xs text-slate-500">Most recently updated requests.</p></div>
            <Link to="/admin" className="text-sm font-semibold text-emerald-700">Manage</Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {(overview?.recentDeliveries || []).map((delivery) => (
              <li key={delivery._id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{delivery.title}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {delivery.clientName}{delivery.riderName ? ` · ${delivery.riderName}` : ''} · {dateTime(delivery.updatedAt)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <Badge tone={statusTone[delivery.status]}>{statusLabel[delivery.status] || delivery.status}</Badge>
                  {delivery.finalAmount != null && <p className="mt-1 text-xs font-semibold">{money(delivery.finalAmount)}</p>}
                </div>
              </li>
            ))}
            {!overview?.recentDeliveries?.length && <li className="p-5 text-sm text-slate-500">No delivery activity yet.</li>}
          </ul>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-slate-100 p-5"><h2 className="font-bold text-slate-900">New accounts</h2></div>
          <ul className="divide-y divide-slate-100">
            {(overview?.recentUsers || []).map((account) => (
              <li key={account._id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{account.name}</p>
                  <p className="truncate text-xs text-slate-500">{account.email} · {dateTime(account.createdAt)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge tone={account.role === 'fleet_owner' ? 'indigo' : account.role === 'rider' ? 'emerald' : 'slate'}>{account.role.replace('_', ' ')}</Badge>
                  {account.isBlocked && <Badge tone="rose">Blocked</Badge>}
                </div>
              </li>
            ))}
            {!overview?.recentUsers?.length && <li className="p-5 text-sm text-slate-500">No accounts yet.</li>}
          </ul>
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-slate-100 p-5"><h2 className="font-bold text-slate-900">Wallet activity</h2></div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50"><tr>
              <th className="table-head px-4 py-3">Account</th>
              <th className="table-head px-4 py-3">Activity</th>
              <th className="table-head px-4 py-3">Amount</th>
              <th className="table-head px-4 py-3">Time</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(overview?.recentTransactions || []).map((transaction) => (
                <tr key={transaction._id}>
                  <td className="px-4 py-3 font-medium text-slate-900">{transaction.userName}</td>
                  <td className="px-4 py-3 text-slate-600">{transaction.description || transaction.type}</td>
                  <td className={`px-4 py-3 font-semibold ${transaction.amount > 0 ? 'text-emerald-700' : 'text-slate-900'}`}>{money(transaction.amount)}</td>
                  <td className="px-4 py-3 text-slate-500">{dateTime(transaction.createdAt)}</td>
                </tr>
              ))}
              {!overview?.recentTransactions?.length && <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-500">No wallet activity yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
