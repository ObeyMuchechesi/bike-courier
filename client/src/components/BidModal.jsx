import { useEffect, useState } from 'react';
import { api, errorMessage, isInsufficientFunds } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { money } from '../lib/format';
import { Modal, Notice } from './ui';

export default function BidModal({ job, open, onClose, onDone }) {
  const { fees, wallet, setWallet } = useAuth();
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsTopUp, setNeedsTopUp] = useState(false);

  const bidFee = fees?.bid ?? 0.5;

  useEffect(() => {
    if (!open || !job) return;
    const suggested = job.offeredAmount
      ? Number(job.offeredAmount)
      : Math.max(1, Math.round(((job.distanceKm || 3) * 0.6 + 1) * 100) / 100);
    setAmount(String(suggested));
    setMessage('');
    setError('');
    setNeedsTopUp(false);
  }, [open, job]);

  if (!open || !job) return null;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNeedsTopUp(false);
    try {
      const { data } = await api.post(`/deliveries/${job._id}/bids`, {
        amount: Number(amount),
        message,
      });
      if (data.wallet) setWallet(data.wallet);
      onDone?.(data.bid);
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not place the bid.'));
      setNeedsTopUp(isInsufficientFunds(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Bid on “${job.title}”`}
      description={`${job.distanceKm ? `${job.distanceKm} km` : 'Distance unknown'} · ${job.bidCount} ${job.bidCount === 1 ? 'bid' : 'bids'} so far`}
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="bid-amount">
            Your price (USD)
          </label>
          <input
            id="bid-amount"
            type="number"
            min="0.01"
            step="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="input text-lg font-semibold"
            required
          />
          {job.offeredAmount ? (
            <p className="mt-1 text-xs text-slate-500">
              Client budget: {money(job.offeredAmount)}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">Pitch a fair price — the client compares all bids.</p>
          )}
        </div>

        <div>
          <label className="label" htmlFor="bid-message">
            Message (optional)
          </label>
          <textarea
            id="bid-message"
            rows="3"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="I can collect within 15 minutes and deliver by 3pm."
            className="input resize-none"
            maxLength={400}
          />
        </div>

        {error && (
          <Notice tone="error">
            {error}
            {needsTopUp && (
              <a href="/wallet" className="ml-1 font-semibold underline">
                Top up your wallet
              </a>
            )}
          </Notice>
        )}

        <div className="rounded-xl bg-slate-50 p-4 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Bid fee (charged once)</span>
            <span className="font-semibold text-slate-900">{money(bidFee)}</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-slate-600">Wallet balance</span>
            <span className={`font-semibold ${wallet.balance < bidFee ? 'text-rose-600' : 'text-emerald-700'}`}>
              {money(wallet.balance, wallet.currency)}
            </span>
          </div>
        </div>

        <button type="submit" disabled={busy} className="btn-primary w-full">
          {busy ? 'Placing bid…' : `Place bid · pay ${money(bidFee)} fee`}
        </button>
      </form>
    </Modal>
  );
}
