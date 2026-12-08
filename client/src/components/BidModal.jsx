import { useEffect, useState } from 'react';
import { api, errorMessage, isInsufficientFunds } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { duration, money } from '../lib/format';
import { Modal, Notice } from './ui';

export default function BidModal({ job, open, onClose, onDone, initialAmount, existingBid = null }) {
  const { fees, user, wallet, setWallet, refresh } = useAuth();
  const [amount, setAmount] = useState('');
  const [eta, setEta] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsTopUp, setNeedsTopUp] = useState(false);

  const freeBids = fees?.freeBids ?? 20;
  const freeLeft = Math.max(0, freeBids - (user?.totalBids || 0));
  const free = freeLeft > 0;
  const bidFee = free ? 0 : fees?.bid ?? 0.05;
  const revising = existingBid?.status === 'pending';

  useEffect(() => {
    if (!open || !job) return;
    const suggested =
      initialAmount ??
      existingBid?.amount ??
      job.startingFare ??
      job.offeredAmount ??
      Math.max(1, Math.round(((job.distanceKm || 3) * 0.75 + 1) * 100) / 100);
    setAmount(String(suggested));
    setEta(job.estimatedMinutes ? String(job.estimatedMinutes) : '');
    setMessage('');
    setError('');
    setNeedsTopUp(false);
  }, [open, job, initialAmount, existingBid]);

  if (!open || !job) return null;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNeedsTopUp(false);
    try {
      const { data } = await (revising
        ? api.put(`/deliveries/${job._id}/bids/${existingBid._id}`, {
            amount: Number(amount),
            etaMinutes: eta === '' ? undefined : Number(eta),
            message,
          })
        : api.post(`/deliveries/${job._id}/bids`, {
            amount: Number(amount),
            etaMinutes: eta === '' ? undefined : Number(eta),
            message,
          }));
      if (data.wallet) setWallet(data.wallet);
      await refresh();
      onDone?.(data.bid, data.charging);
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
      title={`${revising ? 'Update offer for' : 'Bid on'} “${job.title}”`}
      description={`${job.distanceKm ? `${job.distanceKm} km` : 'Distance unknown'}${job.estimatedMinutes ? ` · ${duration(job.estimatedMinutes)}` : ''} · ${job.bidCount} ${job.bidCount === 1 ? 'bid' : 'bids'} so far`}
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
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
          </div>
          <div>
            <label className="label" htmlFor="bid-eta">
              Your ETA (minutes)
            </label>
            <input
              id="bid-eta"
              type="number"
              min="1"
              max="600"
              step="1"
              value={eta}
              onChange={(event) => setEta(event.target.value)}
              className="input"
              placeholder="25"
            />
          </div>
        </div>
        {(job.startingFare ?? job.offeredAmount) != null ? (
          <p className="text-xs text-slate-500">
            Starting fare: {money(job.startingFare ?? job.offeredAmount)} · You can offer less or more.
          </p>
        ) : (
          <p className="text-xs text-slate-500">Pitch a fair price — the client compares all offers.</p>
        )}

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
            <span className="text-slate-600">{revising ? 'Offer revision' : 'Bid fee (charged once)'}</span>
            <span className={`font-semibold ${free ? 'text-emerald-700' : 'text-slate-900'}`}>
              {revising ? 'No extra fee' : free ? `Free · ${freeLeft} of ${freeBids} onboarding bids left` : money(bidFee)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-slate-600">Wallet balance</span>
            <span
              className={`font-semibold ${
                !revising && wallet.balance < bidFee ? 'text-rose-600' : 'text-emerald-700'
              }`}
            >
              {money(wallet.balance, wallet.currency)}
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            A {Math.round((fees?.commissionRate ?? 0.12) * 100)}% commission is deducted from your wallet when
            the delivery is completed.
          </p>
        </div>

        <button type="submit" disabled={busy} className="btn-primary w-full">
          {busy
            ? revising
              ? 'Updating offer…'
              : 'Placing bid…'
            : revising
              ? 'Update offer'
              : free
                ? 'Place bid · no fee'
                : `Place bid · pay ${money(bidFee)} fee`}
        </button>
      </form>
    </Modal>
  );
}
