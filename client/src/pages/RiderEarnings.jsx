import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import WalletCard from '../components/WalletCard';
import { Loader, Notice, PageHeader, StatCard } from '../components/ui';
import { dateTime, money } from '../lib/format';

const TX_LABELS = {
  topup: 'Wallet top-up',
  bid_fee: 'Bid fee',
  unlock_fee: 'Address unlock',
  refund: 'Refund',
  bonus: 'Welcome credit',
  commission: 'Platform commission',
  adjustment: 'Admin adjustment',
};

export default function RiderEarnings() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const { data: summary } = await api.get('/wallet/summary');
      setData(summary);
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not load your earnings.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <Loader label="Adding up your rides…" />;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Earnings"
        title="Your riding income"
        description="Fares you completed this week, after the platform commission. Clients pay you directly; commission comes out of the wallet below."
        action={
          <Link to="/jobs" className="btn-primary">
            Find more jobs
          </Link>
        }
      />

      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <WalletCard>
          <p className="mt-3 text-sm text-emerald-100/80">
            Your fee wallet — separate from the fares clients hand you.
          </p>
        </WalletCard>

        <div className="grid gap-4 sm:grid-cols-2">
          <StatCard
            label="Earned today"
            value={money(data?.today?.earnings ?? 0)}
            hint={`${data?.today?.trips ?? 0} ${data?.today?.trips === 1 ? 'trip' : 'trips'} · ${money(
              data?.today?.commission ?? 0
            )} commission`}
            tone="emerald"
          />
          <StatCard
            label="Earned this week"
            value={money(data?.week?.earnings ?? 0)}
            hint={`${data?.week?.trips ?? 0} ${data?.week?.trips === 1 ? 'trip' : 'trips'} · ${money(
              data?.week?.commission ?? 0
            )} commission`}
          />
          <StatCard label="Fares collected" value={money(data?.week?.gross ?? 0)} hint="Before commission" />
          <StatCard label="Average per trip" value={money(data?.week?.trips ? data.week.earnings / data.week.trips : 0)} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">Completed this week</h2>
            <span className="text-xs text-slate-500">Newest first</span>
          </div>
          {data?.recent?.length ? (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {data.recent.map((trip) => (
                <li key={trip._id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <div className="min-w-0">
                    <Link to={`/deliveries/${trip._id}`} className="block truncate text-sm font-medium text-slate-900 hover:underline">
                      {trip.title}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {dateTime(trip.deliveredAt)} · {money(trip.commission)} commission
                    </p>
                  </div>
                  <span className="whitespace-nowrap text-sm font-bold text-emerald-700">+{money(trip.amount)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-t border-slate-100 px-5 py-6 text-sm text-slate-600">
              No completed deliveries this week yet. Win a bid to start earning.
            </p>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">Wallet activity</h2>
            <Link to="/wallet" className="text-xs font-semibold text-emerald-700 hover:underline">
              Top up
            </Link>
          </div>
          {data?.transactions?.length ? (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {data.transactions.map((tx) => (
                <li key={tx._id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {tx.description || TX_LABELS[tx.type] || tx.type}
                    </p>
                    <p className="text-xs text-slate-500">{dateTime(tx.createdAt)}</p>
                  </div>
                  <span
                    className={`whitespace-nowrap text-sm font-bold ${
                      tx.amount > 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {tx.amount > 0 ? '+' : ''}
                    {money(tx.amount)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-t border-slate-100 px-5 py-6 text-sm text-slate-600">No wallet activity yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
