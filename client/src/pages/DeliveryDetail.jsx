import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage, isInsufficientFunds } from '../api/client';
import BidModal from '../components/BidModal';
import { Badge, Loader, Notice, StatCard } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  bidStatusLabel,
  dateTime,
  km,
  money,
  statusLabel,
  statusTone,
  timeLeft,
  VEHICLES,
} from '../lib/format';

const routeQuery = (stop) =>
  stop?.coordinates?.length === 2
    ? `https://www.google.com/maps/dir/?api=1&destination=${stop.coordinates[1]},${stop.coordinates[0]}`
    : null;

const steps = ['bidding', 'assigned', 'in_transit', 'delivered'];

export default function DeliveryDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, fees, setWallet } = useAuth();
  const [delivery, setDelivery] = useState(null);
  const [bids, setBids] = useState([]);
  const [myBid, setMyBid] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState('');
  const [bidOpen, setBidOpen] = useState(false);

  const isClient = user?.role === 'client';
  const isRider = user?.role === 'rider';

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/deliveries/${id}`);
      setDelivery(data.delivery);
      setMyBid(data.myBid || null);
      if (user.role === 'client' || user.role === 'admin') {
        const { data: bidData } = await api.get(`/deliveries/${id}/bids`);
        setBids(bidData.bids || []);
        setDelivery(bidData.delivery);
      }
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not load this delivery.'));
    } finally {
      setLoading(false);
    }
  }, [id, user.role]);

  useEffect(() => {
    load();
  }, [load]);

  // Bidding is the only state that changes without this user acting.
  useEffect(() => {
    if (!delivery || delivery.status !== 'bidding') return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 9000);
    return () => clearInterval(timer);
  }, [delivery?.status, load]);

  const assignedToMe = useMemo(() => {
    if (!delivery) return false;
    const riderId = delivery.assignedRider?._id || delivery.assignedRider;
    return Boolean(riderId) && String(riderId) === String(user._id);
  }, [delivery, user._id]);

  const run = async (label, fn) => {
    setBusy(label);
    setActionError('');
    try {
      await fn();
    } catch (err) {
      const suffix = isInsufficientFunds(err) ? ' Top up your wallet to continue.' : '';
      setActionError(`${errorMessage(err, 'That did not work.')}${suffix}`);
    } finally {
      setBusy('');
    }
  };

  const unlock = () =>
    run('unlock', async () => {
      const { data } = await api.post(`/deliveries/${id}/unlock`);
      setDelivery(data.delivery);
      if (data.wallet) setWallet(data.wallet);
    });

  const start = () =>
    run('start', async () => {
      const { data } = await api.post(`/deliveries/${id}/status`, { status: 'in_transit' });
      setDelivery(data.delivery);
    });

  const complete = () => {
    if (!window.confirm('Mark this delivery as delivered? This cannot be undone.')) return;
    run('complete', async () => {
      const { data } = await api.post(`/deliveries/${id}/status`, { status: 'delivered' });
      setDelivery(data.delivery);
    });
  };

  const accept = (bidId) => {
    if (!window.confirm('Accept this bid? Every other bid will be declined.')) return;
    run(`accept-${bidId}`, async () => {
      const { data } = await api.post(`/deliveries/${id}/bids/${bidId}/accept`);
      setDelivery(data.delivery);
      await load();
    });
  };

  const cancel = () => {
    if (!window.confirm('Cancel this delivery? Riders will be notified by the next refresh.')) return;
    run('cancel', async () => {
      await api.patch(`/deliveries/${id}`, { status: 'cancelled' });
      navigate('/dashboard');
    });
  };

  if (loading) return <Loader label="Loading delivery…" />;
  if (error) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Notice tone="error">{error}</Notice>
        <Link to="/dashboard" className="btn-ghost mt-4">
          Back to dashboard
        </Link>
      </div>
    );
  }
  if (!delivery) return null;

  const stepIndex = steps.indexOf(delivery.status);
  const pickupMaps = routeQuery(delivery.pickup?.coordinates ? delivery.pickup : null);
  const clientPhone = delivery.client?.phone;
  const riderPhone = delivery.assignedRider?.phone;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{delivery.title}</h1>
            <Badge tone={statusTone[delivery.status]}>{statusLabel[delivery.status]}</Badge>
            {delivery.status === 'bidding' && (
              <span className="text-xs font-semibold text-emerald-700">{timeLeft(delivery.biddingEndsAt)}</span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Posted {dateTime(delivery.createdAt)} · {delivery.bidCount} {delivery.bidCount === 1 ? 'bid' : 'bids'}
            {delivery.distanceKm ? ` · ${km(delivery.distanceKm)}` : ''}
          </p>
        </div>
        <Link to="/dashboard" className="btn-ghost">
          Back
        </Link>
      </div>

      {actionError && <Notice tone="error">{actionError}</Notice>}

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <div className="card p-6">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Route</h2>
            <div className="mt-4 space-y-5">
              <div className="flex gap-3">
                <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full bg-emerald-500 ring-4 ring-emerald-100" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Pickup</p>
                  <p className={`text-sm ${delivery.unlocked ? 'text-slate-900' : 'italic text-slate-500'}`}>
                    {delivery.pickup?.address || delivery.pickup?.area}
                  </p>
                  {delivery.unlocked && pickupMaps && (
                    <a href={pickupMaps} target="_blank" rel="noreferrer" className="text-xs font-semibold text-emerald-700 hover:underline">
                      Open in Maps
                    </a>
                  )}
                </div>
              </div>
              <div className="ml-1.5 h-6 border-l-2 border-dashed border-slate-200" />
              <div className="flex gap-3">
                <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full bg-slate-900 ring-4 ring-slate-100" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Dropoff</p>
                  <p className={`text-sm ${delivery.unlocked ? 'text-slate-900' : 'italic text-slate-500'}`}>
                    {delivery.dropoff?.address || delivery.dropoff?.area}
                  </p>
                  {delivery.unlocked && routeQuery(delivery.dropoff?.coordinates ? delivery.dropoff : null) && (
                    <a
                      href={routeQuery(delivery.dropoff)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Open in Maps
                    </a>
                  )}
                </div>
              </div>
            </div>

            {delivery.description && (
              <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">{delivery.description}</p>
            )}

            <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Weight</dt>
                <dd className="font-medium text-slate-900">{delivery.weight || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Size</dt>
                <dd className="font-medium text-slate-900">{delivery.dimensions || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Distance</dt>
                <dd className="font-medium text-slate-900">{delivery.distanceKm ? km(delivery.distanceKm) : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Budget</dt>
                <dd className="font-medium text-slate-900">
                  {delivery.offeredAmount ? money(delivery.offeredAmount) : 'Open'}
                </dd>
              </div>
            </dl>

            {!delivery.unlocked && isRider && (
              <div className="mt-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-200">
                Exact addresses and contact details are hidden. Unlock them once for{' '}
                <strong>{money(fees?.unlock ?? 0.25)}</strong> from your wallet.
              </div>
            )}
          </div>

          {isClient && (
            <div className="card p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Bids</h2>
                <span className="text-xs text-slate-500">Lowest first · updates live</span>
              </div>

              {bids.length === 0 ? (
                <p className="mt-4 text-sm text-slate-600">
                  No bids yet. Riders get notified as soon as you post — check back shortly.
                </p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {bids.map((bid) => (
                    <li
                      key={bid._id}
                      className="flex flex-col gap-3 rounded-xl p-4 ring-1 ring-slate-200 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <span className="grid h-10 w-10 place-items-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-700">
                          {bid.rider?.name?.charAt(0) || '?'}
                        </span>
                        <div>
                          <p className="font-semibold text-slate-900">{bid.rider?.name || 'Rider'}</p>
                          <p className="text-xs text-slate-500">
                            ★ {bid.rider?.rating?.toFixed(1) || '5.0'} · {bid.rider?.totalDeliveries || 0} deliveries
                            {bid.rider?.vehicleType ? ` · ${VEHICLES[bid.rider.vehicleType]}` : ''}
                          </p>
                          {bid.message && <p className="mt-1 text-xs text-slate-600">“{bid.message}”</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 sm:flex-col sm:items-end">
                        <p className="text-lg font-bold text-slate-900">{money(bid.amount)}</p>
                        {bid.status === 'pending' && delivery.status === 'bidding' ? (
                          <button
                            type="button"
                            onClick={() => accept(bid._id)}
                            disabled={Boolean(busy)}
                            className="btn-primary px-4 py-1.5 text-xs"
                          >
                            {busy === `accept-${bid._id}` ? 'Accepting…' : 'Accept bid'}
                          </button>
                        ) : (
                          <Badge tone={bid.status === 'accepted' ? 'emerald' : 'slate'}>
                            {bidStatusLabel[bid.status]}
                          </Badge>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {delivery.status === 'bidding' && (
                <button type="button" onClick={cancel} disabled={Boolean(busy)} className="mt-5 text-sm font-semibold text-rose-600 hover:underline">
                  Cancel this delivery
                </button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-5">
          <div className="card p-6">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Progress</h2>
            <ol className="mt-4 space-y-3">
              {steps.map((step, index) => {
                const done = stepIndex >= index && delivery.status !== 'cancelled';
                const current = delivery.status === step;
                return (
                  <li key={step} className="flex items-center gap-3">
                    <span
                      className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${
                        done ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {done ? '✓' : index + 1}
                    </span>
                    <span className={`text-sm ${current ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
                      {statusLabel[step]}
                    </span>
                  </li>
                );
              })}
            </ol>
            {delivery.status === 'cancelled' && <Notice tone="error">This delivery was cancelled.</Notice>}
          </div>

          {(clientPhone || riderPhone || delivery.assignedRider) && (
            <div className="card p-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                {isClient ? 'Your rider' : 'Client contact'}
              </h2>
              {isClient && delivery.assignedRider ? (
                <div className="mt-3 space-y-1 text-sm">
                  <p className="font-semibold text-slate-900">{delivery.assignedRider.name}</p>
                  <p className="text-slate-600">
                    {delivery.assignedRider.vehicleType ? VEHICLES[delivery.assignedRider.vehicleType] : 'Rider'} · ★{' '}
                    {delivery.assignedRider.rating?.toFixed(1) || '5.0'}
                  </p>
                  {delivery.assignedRider.phone ? (
                    <a href={`tel:${delivery.assignedRider.phone}`} className="font-semibold text-emerald-700">
                      {delivery.assignedRider.phone}
                    </a>
                  ) : (
                    <p className="text-xs text-slate-500">Phone hidden</p>
                  )}
                </div>
              ) : clientPhone && delivery.unlocked ? (
                <div className="mt-3 space-y-1 text-sm">
                  <p className="font-semibold text-slate-900">{delivery.client?.name}</p>
                  <a href={`tel:${clientPhone}`} className="font-semibold text-emerald-700">
                    {clientPhone}
                  </a>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-600">
                  Unlock the addresses to see the client's phone number.
                </p>
              )}
            </div>
          )}

          {isRider && (
            <div className="card space-y-3 p-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Your actions</h2>

              {!delivery.unlocked && delivery.status !== 'cancelled' && (
                <button type="button" onClick={unlock} disabled={Boolean(busy)} className="btn-ghost w-full">
                  {busy === 'unlock' ? 'Unlocking…' : `Unlock addresses · ${money(fees?.unlock ?? 0.25)}`}
                </button>
              )}

              {delivery.status === 'bidding' && !myBid && (
                <button type="button" onClick={() => setBidOpen(true)} className="btn-primary w-full">
                  Place a bid · {money(fees?.bid ?? 0.5)} fee
                </button>
              )}

              {myBid && (
                <div className="rounded-xl bg-slate-50 p-4 text-sm">
                  <p className="flex items-center justify-between">
                    <span className="text-slate-600">Your bid</span>
                    <span className="font-semibold text-slate-900">{money(myBid.amount)}</span>
                  </p>
                  <p className="mt-1 flex items-center justify-between">
                    <span className="text-slate-600">Status</span>
                    <Badge tone={myBid.status === 'accepted' ? 'emerald' : myBid.status === 'pending' ? 'indigo' : 'slate'}>
                      {bidStatusLabel[myBid.status]}
                    </Badge>
                  </p>
                </div>
              )}

              {assignedToMe && delivery.status === 'assigned' && (
                <button type="button" onClick={start} disabled={Boolean(busy)} className="btn-primary w-full">
                  {busy === 'start' ? 'Starting…' : 'Start delivery'}
                </button>
              )}
              {assignedToMe && delivery.status === 'in_transit' && (
                <button type="button" onClick={complete} disabled={Boolean(busy)} className="btn-dark w-full">
                  {busy === 'complete' ? 'Saving…' : 'Mark as delivered'}
                </button>
              )}
              {assignedToMe && delivery.status === 'delivered' && (
                <Notice tone="success">Delivered. The client pays you the agreed price directly.</Notice>
              )}
            </div>
          )}

          {isClient && delivery.status === 'assigned' && (
            <StatCard label="Agreed price" value={money(bids.find((bid) => bid.status === 'accepted')?.amount || 0)} hint="Pay your rider on delivery" />
          )}
        </div>
      </div>

      <BidModal
        job={delivery}
        open={bidOpen}
        onClose={() => setBidOpen(false)}
        onDone={(bid) => {
          setMyBid({ _id: bid._id, amount: bid.amount, status: 'pending' });
          load();
        }}
      />
    </div>
  );
}
