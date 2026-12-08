import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { duration, money, VEHICLES } from '../lib/format';
import { Notice } from './ui';

export default function BidCarousel({ deliveryId, bids, slideSeconds = 30, onAccepted, onDeclined }) {
  const [currentId, setCurrentId] = useState(null);
  const [seconds, setSeconds] = useState(slideSeconds);
  const [turn, setTurn] = useState(0);
  const [paused, setPaused] = useState(false);
  const [incoming, setIncoming] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const knownIds = useRef(new Set());
  const knownRequeues = useRef(new Map());
  const incomingTimer = useRef(null);
  const presentedRef = useRef('');

  const index = Math.max(0, bids.findIndex((bid) => bid._id === currentId));
  const current = bids[index] || null;
  const currentBidId = current?._id;

  useEffect(() => {
    const ids = new Set(bids.map((bid) => bid._id));
    const requeued = bids.find(
      (bid) => bid.requeuedAt && knownRequeues.current.get(bid._id) !== bid.requeuedAt
    );
    const newcomer = bids.find((bid) => !knownIds.current.has(bid._id));

    if (knownIds.current.size > 0 && requeued) {
      setCurrentId(requeued._id);
      setSeconds(slideSeconds);
      setTurn((value) => value + 1);
      setIncoming({ ...requeued, isReshow: true });
      setPaused(false);
      clearTimeout(incomingTimer.current);
      incomingTimer.current = setTimeout(() => setIncoming(null), 4000);
    } else if (knownIds.current.size > 0 && newcomer) {
      setIncoming(newcomer);
      setPaused(true);
      clearTimeout(incomingTimer.current);
      incomingTimer.current = setTimeout(() => {
        setIncoming(null);
        setPaused(false);
      }, 4000);
    }

    knownIds.current = ids;
    knownRequeues.current = new Map(bids.map((bid) => [bid._id, bid.requeuedAt || null]));
    if (!bids.length) {
      setCurrentId(null);
      return;
    }
    if (!currentId || !ids.has(currentId)) {
      setCurrentId(bids[0]._id);
      setSeconds(slideSeconds);
    }
  }, [bids, currentId, slideSeconds]);

  useEffect(
    () => () => {
      clearTimeout(incomingTimer.current);
    },
    []
  );

  const advance = useCallback(() => {
    if (!bids.length) return;
    const next = bids[(index + 1) % bids.length];
    setCurrentId(next._id);
    setSeconds(slideSeconds);
    setTurn((value) => value + 1);
  }, [bids, index, slideSeconds]);

  useEffect(() => {
    if (paused || !current) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        setSeconds((value) => Math.max(0, value - 0.25));
      }
    }, 250);
    return () => clearInterval(timer);
  }, [paused, current]);

  useEffect(() => {
    if (!paused && current && seconds <= 0) advance();
  }, [seconds, paused, current, advance]);

  useEffect(() => {
    if (!currentBidId) return;
    const presentationKey = `${turn}:${currentBidId}`;
    if (presentedRef.current === presentationKey) return;
    presentedRef.current = presentationKey;
    api.post(`/deliveries/${deliveryId}/bids/${currentBidId}/presented`).catch(() => {});
  }, [currentBidId, deliveryId, turn]);

  const skip = () => {
    if (!current) return;
    api.post(`/deliveries/${deliveryId}/bids/${current._id}/skip`).catch(() => {});
    advance();
  };

  const accept = async () => {
    if (!current) return;
    setBusy('accept');
    setError('');
    try {
      const { data } = await api.post(`/deliveries/${deliveryId}/bids/${current._id}/accept`);
      onAccepted(data.delivery);
    } catch (err) {
      setError(errorMessage(err, 'Could not accept this bid.'));
    } finally {
      setBusy('');
    }
  };

  const decline = async () => {
    if (!current) return;
    setBusy('decline');
    setError('');
    try {
      await api.post(`/deliveries/${deliveryId}/bids/${current._id}/decline`);
      onDeclined?.();
    } catch (err) {
      setError(errorMessage(err, 'Could not decline this bid.'));
    } finally {
      setBusy('');
    }
  };

  if (!bids.length) {
    return (
      <div className="py-8 text-center">
        <div className="mx-auto h-12 w-12 animate-pulse rounded-full bg-brand-100" />
        <p className="mt-4 text-sm font-semibold text-slate-900">Waiting for riders…</p>
        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
          Nearby riders can see this request. New bids will join the carousel automatically.
        </p>
      </div>
    );
  }

  const progress = Math.max(0, Math.min(100, (seconds / slideSeconds) * 100));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Riders interested</h2>
          <p className="mt-0.5 text-xs text-slate-500">One rider at a time · new bids join automatically</p>
        </div>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          {bids.length} {bids.length === 1 ? 'bid' : 'bids'}
        </span>
      </div>

      {incoming && (
        <div className="rounded-xl bg-brand-600 px-4 py-2.5 text-center text-xs font-semibold text-white" role="status">
          {incoming.isReshow ? 'Rider is back in the queue' : 'New rider joined'} —{' '}
          {incoming.rider?.name?.split(' ')[0] || 'A rider'} bid {money(incoming.amount)}
        </div>
      )}

      <div className="flex items-center justify-between text-xs font-medium text-slate-500">
        <span>
          {index + 1} of {bids.length}
        </span>
        <span>{paused ? 'Paused for new bid' : `${Math.ceil(seconds)}s left`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full bg-brand-500 transition-[width] duration-200 ${paused ? 'opacity-50' : ''}`}
          style={{ width: `${progress}%` }}
        />
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div key={current._id} className="animate-sheet-up rounded-2xl bg-slate-50 p-5 ring-1 ring-slate-200">
        <div className="flex items-center gap-3">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-brand-100 text-xl font-bold text-brand-700">
            {current.rider?.name?.charAt(0) || '?'}
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-slate-900">{current.rider?.name || 'Rider'}</p>
            <p className="text-xs text-slate-500">
              ★ {Number(current.rider?.rating ?? 5).toFixed(1)} ({current.rider?.ratingCount || 0}) ·{' '}
              {current.rider?.totalDeliveries || 0} deliveries
            </p>
            <p className="text-xs text-slate-500">
              {VEHICLES[current.rider?.vehicleType] || 'Bike rider'}
              {current.rider?.carrierCapacityKg ? ` · up to ${current.rider.carrierCapacityKg} kg` : ''}
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-white p-4 text-center ring-1 ring-slate-200">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Bid</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">{money(current.amount)}</p>
          </div>
          <div className="rounded-xl bg-white p-4 text-center ring-1 ring-slate-200">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Pickup ETA</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">
              {current.etaMinutes ? duration(current.etaMinutes) : '—'}
            </p>
          </div>
        </div>

        {current.message && (
          <p className="mt-4 rounded-xl bg-white p-3 text-sm text-slate-600 ring-1 ring-slate-200">“{current.message}”</p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {current.rider?.hasInsulatedBox && (
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">Insulated box</span>
          )}
          {current.rider?.carrierCapacityKg && (
            <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200">
              {current.rider.carrierCapacityKg} kg capacity
            </span>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={skip}
            className="rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-100 active:scale-[0.98]"
          >
            Next rider
          </button>
          <button
            type="button"
            onClick={accept}
            disabled={Boolean(busy)}
            className="btn-primary px-4 py-3 active:scale-[0.98] disabled:opacity-50"
          >
            {busy === 'accept' ? 'Accepting…' : `Accept · ${money(current.amount)}`}
          </button>
          <button
            type="button"
            onClick={decline}
            disabled={Boolean(busy)}
            className="col-span-2 rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
          >
            {busy === 'decline' ? 'Declining…' : 'Decline this bid'}
          </button>
        </div>
      </div>

      <p className="text-center text-[11px] leading-relaxed text-slate-500">
        Unpicked riders cycle back until you choose one or bidding ends. Declined bids are removed. Accepting declines every other bid.
      </p>
    </div>
  );
}
