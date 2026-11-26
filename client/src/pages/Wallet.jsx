import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { Loader, Notice, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { dateTime, money } from '../lib/format';

const PRESETS = [2, 5, 10, 20];

const TX_LABELS = {
  topup: 'Wallet top-up',
  bid_fee: 'Bid fee',
  unlock_fee: 'Address unlock',
  refund: 'Refund',
  bonus: 'Welcome credit',
  commission: 'Platform commission',
  adjustment: 'Admin adjustment',
};

const METHODS = [
  { id: 'ecocash', label: 'EcoCash', hint: 'USSD prompt on your phone' },
  { id: 'onemoney', label: 'OneMoney', hint: 'USSD prompt on your phone' },
  { id: 'web', label: 'PayNow checkout', hint: 'Card or other options in a new tab' },
];

export default function Wallet() {
  const { wallet, setWallet, fees, payments, user, refresh } = useAuth();
  const [searchParams] = useSearchParams();
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState('5');
  const [method, setMethod] = useState('ecocash');
  const [phone, setPhone] = useState(user?.phone || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pendingRef, setPendingRef] = useState(searchParams.get('reference') || '');
  const [pending, setPending] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/wallet');
      setTransactions(data.transactions || []);
      setWallet(data.wallet);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your wallet.'));
    } finally {
      setLoading(false);
    }
  }, [setWallet]);

  useEffect(() => {
    load();
  }, [load]);

  // Mobile money finishes on the payer's handset, so poll the PayNow status.
  useEffect(() => {
    if (!pendingRef) return undefined;
    let active = true;

    const check = async () => {
      try {
        const { data } = await api.get(`/wallet/payments/${pendingRef}`);
        if (!active) return;
        setPending(data.payment);
        setWallet(data.wallet);
        if (data.payment.status === 'paid') {
          setPendingRef('');
          setNotice(`Payment received — ${money(data.payment.amount)} added to your wallet.`);
          await load();
          refresh();
        } else if (['cancelled', 'failed'].includes(data.payment.status)) {
          setPendingRef('');
          setError('That payment did not go through. You can try again.');
          await load();
        }
      } catch {
        // keep polling; transient network errors are expected on mobile
      }
    };

    check();
    const timer = setInterval(check, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pendingRef, setWallet, load, refresh]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/wallet/topup', {
        amount: Number(amount),
        method,
        phone,
      });
      setPending(data.payment);
      setPendingRef(data.payment.reference);

      if (data.mode === 'mobile') {
        setNotice(data.instructions);
      } else if (data.redirectUrl) {
        window.open(data.redirectUrl, '_blank', 'noopener');
        setNotice('Complete the PayNow checkout in the new tab. This page updates automatically.');
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not start the top-up.'));
    } finally {
      setBusy(false);
    }
  };

  const bidFee = money(fees?.bid ?? 0.5);
  const unlockFee = money(fees?.unlock ?? 0.25);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Wallet"
        title="Prepaid access"
        description={`Bids cost ${bidFee} and address unlocks cost ${unlockFee}. Top up so you never miss a job.`}
      />

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900 p-7 text-white shadow-lg">
          <p className="text-xs uppercase tracking-widest text-emerald-200">Available balance</p>
          <p className="mt-2 text-5xl font-extrabold">{money(wallet.balance, wallet.currency)}</p>
          <p className="mt-3 text-sm text-emerald-100/80">
            Covers roughly {Math.floor((wallet.balance || 0) / (fees?.bid ?? 0.5))} bids and{' '}
            {Math.floor((wallet.balance || 0) / (fees?.unlock ?? 0.25))} unlocks.
          </p>

          {pending && pending.status === 'pending' && (
            <div className="mt-5 rounded-xl bg-white/10 p-4 text-sm ring-1 ring-white/20">
              <p className="font-semibold">Waiting for {money(pending.amount)}</p>
              <p className="mt-1 text-xs text-emerald-100/90">
                {pending.instructions || 'Confirm the payment on your phone. This page updates automatically.'}
              </p>
              <p className="mt-2 font-mono text-[11px] text-emerald-200/80">Ref: {pending.reference}</p>
            </div>
          )}
        </div>

        <form onSubmit={submit} className="card space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">Top up</h2>

          {!payments.paynow && (
            <Notice tone="warning">
              PayNow is not configured yet, so self-service top-ups are paused. Contact support to have
              credit added to your wallet.
            </Notice>
          )}

          <div>
            <label className="label">Amount (USD)</label>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setAmount(String(value))}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold ring-1 transition ${
                    Number(amount) === value
                      ? 'bg-emerald-600 text-white ring-emerald-600'
                      : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
                  }`}
                >
                  ${value}
                </button>
              ))}
              <input
                type="number"
                min="1"
                max="500"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="input w-28"
                aria-label="Custom amount"
                required
              />
            </div>
          </div>

          <div>
            <label className="label">Pay with</label>
            <div className="grid gap-2">
              {METHODS.map((option) => (
                <label
                  key={option.id}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-3 ring-1 transition ${
                    method === option.id ? 'bg-emerald-50 ring-2 ring-emerald-500' : 'bg-white ring-slate-300'
                  }`}
                >
                  <span>
                    <span className="block text-sm font-semibold text-slate-900">{option.label}</span>
                    <span className="block text-xs text-slate-500">{option.hint}</span>
                  </span>
                  <input
                    type="radio"
                    name="method"
                    value={option.id}
                    checked={method === option.id}
                    onChange={() => setMethod(option.id)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
              ))}
            </div>
          </div>

          {method !== 'web' && (
            <div>
              <label className="label" htmlFor="phone">
                Mobile number
              </label>
              <input
                id="phone"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className="input"
                placeholder="0771234567"
                required
              />
            </div>
          )}

          <button type="submit" disabled={busy || !payments.paynow} className="btn-primary w-full">
            {busy ? 'Starting payment…' : `Top up ${money(Number(amount) || 0)}`}
          </button>
          <p className="text-center text-xs text-slate-500">
            Payments are processed by PayNow. Your balance updates as soon as they confirm.
          </p>
        </form>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">Transaction history</h2>
          <span className="text-xs text-slate-500">Newest first</span>
        </div>

        {loading ? (
          <Loader label="Loading transactions…" />
        ) : transactions.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-slate-600">No transactions yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {transactions.map((tx) => (
              <li key={tx._id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {tx.description || TX_LABELS[tx.type] || tx.type}
                  </p>
                  <p className="text-xs text-slate-500">
                    {dateTime(tx.createdAt)}
                    {tx.balanceAfter != null ? ` · balance ${money(tx.balanceAfter)}` : ''}
                  </p>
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
        )}
      </div>
    </div>
  );
}
