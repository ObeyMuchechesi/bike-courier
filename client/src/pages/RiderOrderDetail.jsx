import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage, isInsufficientFunds } from '../api/client';
import BidModal from '../components/BidModal';
import { Loader, Notice } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { CATEGORIES, duration, km, money } from '../lib/format';

export default function RiderOrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { fees, user, wallet, setWallet } = useAuth();
  const [delivery, setDelivery] = useState(null);
  const [myBid, setMyBid] = useState(null);
  const [bidAmount, setBidAmount] = useState('');
  const [bidOpen, setBidOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reshowBusy, setReshowBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setDelivery(null);
    setMyBid(null);
    setError('');
    const load = async () => {
      try {
        const { data } = await api.get(`/deliveries/${id}`);
        if (!active) return;
        setDelivery(data.delivery);
        setMyBid(data.myBid || null);
        setBidAmount(String(data.delivery.startingFare ?? data.delivery.offeredAmount ?? ''));
        setError('');
      } catch (err) {
        if (active) setError(errorMessage(err, 'Could not load this job.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (delivery?.status !== 'bidding' || myBid?.status !== 'pending') return undefined;
    let active = true;
    const poll = async () => {
      try {
        const { data } = await api.get(`/deliveries/${id}`);
        if (!active) return;
        setDelivery(data.delivery);
        setMyBid(data.myBid || null);
      } catch (err) {
        if (active) setError(errorMessage(err, 'Could not refresh your offer status.'));
      }
    };
    const timer = setInterval(poll, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [delivery?.status, id, myBid?.status]);

  const reshow = async () => {
    if (!myBid) return;
    setReshowBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(`/deliveries/${id}/bids/${myBid._id}/reshow`);
      setMyBid(data.bid);
      setNotice('Your offer has been added back to the client’s queue for another 30-second display.');
    } catch (err) {
      setError(errorMessage(err, 'Could not ask to be shown again.'));
    } finally {
      setReshowBusy(false);
    }
  };

  const unlock = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/deliveries/${id}/unlock`);
      setDelivery(data.delivery);
      if (data.wallet) setWallet(data.wallet);
    } catch (err) {
      const topUp = isInsufficientFunds(err) ? ' Top up your wallet to unlock the addresses.' : '';
      setError(`${errorMessage(err, 'Could not unlock the addresses.')}${topUp}`);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loader label="Loading job details…" />;
  if (error && !delivery) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-10">
        <Notice tone="error">{error}</Notice>
        <Link to="/jobs" className="btn-ghost">Back to jobs</Link>
      </div>
    );
  }
  if (!delivery) return null;

  const freeBids = fees?.freeBids ?? 20;
  const freeBidsLeft = Math.max(0, freeBids - (user.totalBids || 0));
  const bidFee = fees?.bid ?? 0.05;
  const startingFare = delivery.startingFare ?? delivery.offeredAmount;
  const needsBidTopUp = !myBid && freeBidsLeft === 0 && wallet.balance < bidFee;
  const canReviseOffer = user.isAvailable && delivery.status === 'bidding' && myBid?.status === 'pending';

  const adjustBid = (change) => {
    setBidAmount((value) => {
      const amount = Number(value) || 0;
      return String(Math.max(0.01, Math.round((amount + change) * 100) / 100));
    });
  };

  const openBid = (amount = bidAmount) => {
    setBidAmount(String(amount));
    setBidOpen(true);
  };

  const pickup = delivery.pickup?.address || delivery.pickup?.area || 'Pickup area unavailable';
  const dropoff = delivery.dropoff?.address || delivery.dropoff?.area || 'Drop-off area unavailable';

  return (
    <div className="min-h-full bg-ink-100 pb-32">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-ink-100 bg-white/95 px-4 py-4 backdrop-blur">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink-100 text-2xl text-ink-700 active:scale-95"
          aria-label="Go back"
        >
          ←
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-500">Delivery request</p>
          <h1 className="truncate text-base font-bold text-ink-900">{delivery.title}</h1>
        </div>
        <span className="shrink-0 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700">
          {delivery.status === 'bidding' ? 'Open' : delivery.status}
        </span>
      </header>

      <main className="mx-auto max-w-xl space-y-4 p-4">
        {error && <Notice tone="error">{error}</Notice>}
        {notice && <Notice tone="success">{notice}</Notice>}
        {!user.isAvailable && delivery.status === 'bidding' && (
          <Notice tone="info">Go online from the rider dashboard before sending or updating an offer.</Notice>
        )}

        <section className="rounded-3xl bg-white p-5 shadow-card">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <span className="inline-flex rounded-full bg-brand-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-brand-700">
                {CATEGORIES[delivery.parcelCategory] || 'Parcel'}
              </span>
              <h2 className="mt-2 text-xl font-extrabold leading-tight text-ink-900">{delivery.title}</h2>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Distance</p>
              <p className="mt-1 text-lg font-bold text-ink-900">{km(delivery.distanceKm)}</p>
            </div>
          </div>

          <div className="relative space-y-6 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-0.5 before:bg-ink-200">
            <div className="relative flex gap-4">
              <span className="relative z-10 mt-1 h-3 w-3 shrink-0 rounded-full border-2 border-brand-600 bg-white" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-ink-500">Pickup</p>
                <p className={`mt-0.5 text-sm font-medium ${delivery.unlocked ? 'text-ink-900' : 'text-ink-600'}`}>
                  {pickup}
                </p>
              </div>
            </div>
            <div className="relative flex gap-4">
              <span className="relative z-10 mt-1 h-3 w-3 shrink-0 rounded-full bg-rose-500" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wide text-ink-500">Drop-off</p>
                <p className={`mt-0.5 text-sm font-medium ${delivery.unlocked ? 'text-ink-900' : 'text-ink-600'}`}>
                  {dropoff}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2 border-t border-ink-100 pt-4 text-xs text-ink-600">
            {delivery.weightKg && <span className="rounded-full bg-ink-100 px-3 py-1.5">{delivery.weightKg} kg</span>}
            {delivery.estimatedMinutes && (
              <span className="rounded-full bg-ink-100 px-3 py-1.5">~{duration(delivery.estimatedMinutes)}</span>
            )}
            {delivery.isFragile && <span className="rounded-full bg-amber-50 px-3 py-1.5 text-amber-800">Fragile</span>}
            {delivery.requiresInsulatedBag && (
              <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-indigo-800">Insulated box required</span>
            )}
          </div>

          {delivery.parcelCategory === 'food' && (
            <div className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm">
              <p className="font-semibold text-amber-950">
                {delivery.foodOrderMode === 'rider_purchase' ? 'Buy food at the outlet' : 'Collect the ready food order'}
              </p>
              <p className="mt-1 text-amber-900">
                Outlet: {delivery.foodOutletName || (delivery.unlocked ? 'Not specified' : 'Unlock to see outlet')}
              </p>
              {delivery.foodItems && <p className="mt-2 whitespace-pre-wrap text-amber-900">{delivery.foodItems}</p>}
              <p className="mt-2 text-xs text-amber-800">
                Food costs are paid to the outlet directly, outside BikeCourier.
              </p>
            </div>
          )}

          {!delivery.unlocked && (
            <button
              type="button"
              onClick={unlock}
              disabled={busy || delivery.status === 'cancelled'}
              className="mt-4 w-full rounded-2xl border border-ink-200 py-3 text-sm font-semibold text-ink-700 transition hover:bg-ink-50 disabled:opacity-60"
            >
              {busy ? 'Unlocking…' : `Reveal exact addresses · ${money(fees?.unlock ?? 0.25)}`}
            </button>
          )}
        </section>

        <section className="rounded-3xl bg-white p-5 shadow-card">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-500">Starting fare</p>
          <p className="mt-1 text-3xl font-extrabold tracking-tight text-ink-900">
            {startingFare == null ? '—' : money(startingFare)}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-ink-500">
            You may offer less or more. The client chooses which rider to accept.
          </p>
        </section>

        {myBid ? (
          <section className="rounded-3xl bg-white p-5 shadow-card">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-ink-500">Your bid</p>
                <p className="mt-1 text-2xl font-extrabold text-ink-900">{money(myBid.amount)}</p>
              </div>
              <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-bold capitalize text-indigo-700">
                {myBid.status}
              </span>
            </div>
            {canReviseOffer && (
              <button
                type="button"
                onClick={() => openBid(myBid.amount)}
                className="btn-primary mt-4 w-full"
              >
                Update your offer
              </button>
            )}
            {myBid.canReshow && (
              <div className="mt-4 rounded-2xl bg-brand-50 p-4">
                <p className="text-sm font-semibold text-ink-900">The client has seen your offer for 30 seconds.</p>
                <p className="mt-1 text-xs text-ink-600">You can ask to be shown once more.</p>
                <button
                  type="button"
                  onClick={reshow}
                  disabled={!user.isAvailable || reshowBusy}
                  className="btn-primary mt-3 w-full disabled:opacity-50"
                >
                  {reshowBusy
                    ? 'Sending…'
                    : !user.isAvailable
                      ? 'Go online to show again'
                      : 'Show me again'}
                </button>
              </div>
            )}
          </section>
        ) : delivery.status === 'bidding' ? (
          <section className="rounded-3xl bg-white p-5 shadow-card">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-500">Your counter-offer</p>
            <div className="mt-3 flex items-center gap-4">
              <button
                type="button"
                onClick={() => adjustBid(-0.5)}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink-100 text-2xl font-bold text-ink-900 active:bg-ink-200"
                aria-label="Decrease bid by 50 cents"
              >
                −
              </button>
              <label className="flex min-w-0 flex-1 items-center justify-center gap-1">
                <span className="text-3xl font-bold text-brand-600">$</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={bidAmount}
                  onChange={(event) => setBidAmount(event.target.value)}
                  className="w-32 border-0 bg-transparent p-0 text-center text-4xl font-extrabold text-ink-900 focus:ring-0"
                  aria-label="Your bid amount in US dollars"
                />
              </label>
              <button
                type="button"
                onClick={() => adjustBid(0.5)}
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink-100 text-2xl font-bold text-ink-900 active:bg-ink-200"
                aria-label="Increase bid by 50 cents"
              >
                +
              </button>
            </div>
            <div className="mt-5 flex items-center justify-between border-t border-ink-100 pt-4 text-sm">
              <span className="text-ink-600">Wallet balance</span>
              <span className={`font-bold ${needsBidTopUp ? 'text-rose-600' : 'text-ink-900'}`}>
                {money(wallet.balance, wallet.currency)}
              </span>
            </div>
            <p className="mt-1 text-xs text-ink-500">
              {freeBidsLeft > 0
                ? `${freeBidsLeft} of ${freeBids} free bids remaining`
                : `Bid fee: ${money(bidFee)}`}
            </p>
            <p className="mt-1 text-xs text-ink-500">
              {Math.round((fees?.commissionRate ?? 0.12) * 100)}% commission is charged on completion.
            </p>
            {needsBidTopUp && (
              <Notice tone="error">
                Your balance does not cover the bid fee. <Link to="/wallet" className="font-bold underline">Top up wallet</Link>
              </Notice>
            )}
          </section>
        ) : (
          <Notice tone="info">This delivery is no longer accepting bids.</Notice>
        )}
      </main>

      {user.isAvailable && delivery.status === 'bidding' && (!myBid || canReviseOffer) && (
        <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-ink-100 bg-white/95 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className={`mx-auto grid max-w-xl gap-3 ${startingFare != null && !myBid ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
            {!myBid && startingFare != null && (
              <button
                type="button"
                onClick={() => openBid(startingFare)}
                className="min-h-14 rounded-2xl border-2 border-brand-600 bg-brand-50 px-4 py-4 text-sm font-bold text-brand-700 active:scale-[.98]"
              >
                Offer starting fare · {money(startingFare)}
              </button>
            )}
            <button
              type="button"
              onClick={() => openBid(myBid?.amount ?? bidAmount)}
              disabled={!Number.isFinite(Number(bidAmount)) || Number(bidAmount) <= 0}
              className="min-h-14 rounded-2xl bg-brand-600 px-4 py-4 text-sm font-bold text-white active:scale-[.98] disabled:opacity-50"
            >
              {myBid ? 'Update your offer' : 'Send offer'}
            </button>
          </div>
        </footer>
      )}

      <BidModal
        job={delivery}
        initialAmount={bidAmount}
        existingBid={myBid}
        open={bidOpen}
        onClose={() => setBidOpen(false)}
        onDone={(bid) => {
          setMyBid({ _id: bid._id, amount: bid.amount, etaMinutes: bid.etaMinutes, status: 'pending' });
        }}
      />
    </div>
  );
}
