import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage, isInsufficientFunds } from '../api/client';
import BidModal from '../components/BidModal';
import BidCarousel from '../components/BidCarousel';
import DeliveryPhoto from '../components/DeliveryPhoto';
import PhotoCapture from '../components/PhotoCapture';
import { Badge, Loader, Modal, Notice, StatCard } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  bidStatusLabel,
  CATEGORIES,
  dateTime,
  duration,
  km,
  money,
  relativeTime,
  statusLabel,
  statusTone,
  timeLeft,
  VEHICLES,
} from '../lib/format';

const routeQuery = (stop) => {
  if (stop?.coordinates?.length !== 2) return null;
  const [lng, lat] = stop.coordinates;
  const isApple =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return isApple
    ? `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
};

const routeDistanceLabel = (distanceMeters) =>
  distanceMeters >= 1000 ? km(distanceMeters / 1000) : `${Math.round(distanceMeters / 10) * 10} m`;

const MapCanvas = lazy(() => import('../components/MapCanvas'));

const steps = ['bidding', 'assigned', 'picked_up', 'in_transit', 'delivered'];
const LIVE = ['assigned', 'picked_up', 'in_transit'];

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
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [bidOpen, setBidOpen] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [trackingOn, setTrackingOn] = useState(false);
  const [roadRoute, setRoadRoute] = useState(null);
  const [routeError, setRouteError] = useState('');
  const [ratingComment, setRatingComment] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);
  const lastRouteRequest = useRef({ deliveryId: '', destination: '', at: 0 });

  const isClient = user?.role === 'client';
  const isRider = user?.role === 'rider';

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/deliveries/${id}`);
      setDelivery(data.delivery);
      setMyBid(data.myBid || null);
      if (user.role === 'client') {
        const endpoint = data.delivery.status === 'bidding' ? 'queue' : 'bids';
        const { data: bidData } = await api.get(`/deliveries/${id}/${endpoint}`);
        setBids(bidData.bids || []);
        setDelivery(bidData.delivery);
      } else if (user.role === 'admin') {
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

  // Everything before drop-off can change without this user acting.
  useEffect(() => {
    if (!delivery || !['bidding', 'assigned', 'picked_up', 'in_transit'].includes(delivery.status)) {
      return undefined;
    }
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 10000);
    return () => clearInterval(timer);
  }, [delivery?.status, load]);

  const assignedToMe = useMemo(() => {
    if (!delivery) return false;
    const riderId = delivery.assignedRider?._id || delivery.assignedRider;
    return Boolean(riderId) && String(riderId) === String(user._id);
  }, [delivery, user._id]);

  useEffect(() => {
    if (!delivery || !LIVE.includes(delivery.status) || (!isClient && !assignedToMe)) {
      setRoadRoute(null);
      setRouteError('');
      return undefined;
    }

    const destination = isRider && delivery.status === 'assigned' ? 'pickup' : 'dropoff';
    const origin = delivery.tracking || user.location;
    const params =
      isRider && origin && Number.isFinite(Number(origin.lat)) && Number.isFinite(Number(origin.lng))
        ? { lat: Number(origin.lat), lng: Number(origin.lng) }
        : undefined;

    if (isRider && !params) {
      setRoadRoute(null);
      setRouteError('Share your location to plan a road route to the next stop.');
      return undefined;
    }

    const now = Date.now();
    const previousRequest = lastRouteRequest.current;
    if (
      isRider &&
      previousRequest.deliveryId === id &&
      previousRequest.destination === destination &&
      now - previousRequest.at < 30000
    ) {
      return undefined;
    }
    lastRouteRequest.current = { deliveryId: id, destination, at: now };

    let cancelled = false;
    setRouteError('');
    api
      .get(`/deliveries/${id}/route`, { params })
      .then(({ data }) => {
        if (cancelled) return;
        setRoadRoute(data.route);
        if (!['ors', 'osrm'].includes(data.route?.source)) {
          setRouteError('Road routing is unavailable right now. Use the maps app for turn-by-turn directions.');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setRoadRoute(null);
        setRouteError(errorMessage(err, 'Could not load the road route.'));
      });

    return () => {
      cancelled = true;
    };
  }, [
    assignedToMe,
    delivery?.status,
    delivery?.tracking?.lat,
    delivery?.tracking?.lng,
    id,
    isClient,
    isRider,
    user.location?.lat,
    user.location?.lng,
  ]);

  // Share the rider's live position while the parcel is assigned.
  useEffect(() => {
    if (!trackingOn || !assignedToMe) return undefined;
    if (!delivery || !['assigned', 'picked_up', 'in_transit'].includes(delivery.status)) return undefined;
    if (!navigator.geolocation) {
      setNotice('This browser cannot share a location.');
      return undefined;
    }

    const ping = () =>
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          try {
            const { data } = await api.post(`/deliveries/${id}/location`, {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
            });
            setDelivery((current) => (current ? { ...current, tracking: data.tracking } : current));
            setNotice(`Live location shared ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.`);
          } catch {
            setNotice('Could not share your location — check your connection.');
          }
        },
        () => {
          setNotice('Location permission was declined.');
          setTrackingOn(false);
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );

    ping();
    const timer = setInterval(ping, 15000);
    return () => clearInterval(timer);
  }, [trackingOn, assignedToMe, delivery?.status, id]);

  const run = async (label, fn) => {
    setBusy(label);
    setActionError('');
    setNotice('');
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

  const advance = (status, label) =>
    run(label, async () => {
      const { data } = await api.post(`/deliveries/${id}/status`, { status });
      setDelivery(data.delivery);
    });

  const complete = () => {
    if (otpInput.trim().length !== 4) {
      setActionError('Ask the client for the 4-digit handover code.');
      return;
    }
    run('complete', async () => {
      const { data } = await api.post(`/deliveries/${id}/status`, {
        status: 'delivered',
        otp: otpInput.trim(),
      });
      setDelivery(data.delivery);
      if (data.wallet) setWallet(data.wallet);
      if (data.charging?.commission) {
        setNotice(`Delivered. ${money(data.charging.commission)} commission was deducted from your wallet.`);
      }
      setTrackingOn(false);
    });
  };

  const bidAccepted = (updatedDelivery) => {
    setDelivery(updatedDelivery);
    setNotice('Rider accepted. Every other bid was declined — you can now track the delivery.');
    load();
  };

  const cancel = () => {
    if (!window.confirm('Cancel this delivery? Riders will be notified by the next refresh.')) return;
    run('cancel', async () => {
      await api.patch(`/deliveries/${id}`, { status: 'cancelled' });
      navigate('/dashboard');
    });
  };

  const rate = async (score) => {
    setRatingBusy(true);
    setActionError('');
    try {
      const { data } = await api.post(`/deliveries/${id}/rate`, { score, comment: ratingComment });
      setDelivery(data.delivery);
      setRatingComment('');
      setNotice(
        isRider
          ? 'Thanks — your rating helps good clients stand out.'
          : 'Thanks — your rating helps good riders stand out.'
      );
    } catch (err) {
      setActionError(errorMessage(err, 'Could not save your rating.'));
    } finally {
      setRatingBusy(false);
    }
  };

  const sendSos = () =>
    run('sos', async () => {
      const { data } = await api.post('/safety/sos', { deliveryId: id });
      setSosOpen(false);
      setNotice(data.message || 'SOS logged. Help is on the way.');
    });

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
  const dropoffMaps = routeQuery(delivery.dropoff?.coordinates ? delivery.dropoff : null);
  const clientPhone = delivery.client?.phone;
  const riderPhone = delivery.assignedRider?.phone;
  const showTracking = delivery.tracking && LIVE.includes(delivery.status);
  const nextStop = delivery.status === 'assigned' ? delivery.pickup : delivery.dropoff;
  const nextStopMaps = routeQuery(nextStop);

  const mapMarkers = [];
  if (
    delivery.unlocked &&
    delivery.pickup?.coordinates?.length === 2 &&
    (!assignedToMe || delivery.status === 'assigned')
  ) {
    mapMarkers.push({
      id: 'pickup',
      lng: delivery.pickup.coordinates[0],
      lat: delivery.pickup.coordinates[1],
      tone: 'brand',
      label: 'P',
    });
  }
  if (
    delivery.unlocked &&
    delivery.dropoff?.coordinates?.length === 2 &&
    (!assignedToMe || delivery.status !== 'assigned')
  ) {
    mapMarkers.push({
      id: 'dropoff',
      lng: delivery.dropoff.coordinates[0],
      lat: delivery.dropoff.coordinates[1],
      tone: 'ink',
      label: 'D',
    });
  }
  if (showTracking) {
    mapMarkers.push({ id: 'rider', lat: delivery.tracking.lat, lng: delivery.tracking.lng, tone: 'rose', label: 'R' });
  }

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
            {delivery.estimatedMinutes ? ` · ~${duration(delivery.estimatedMinutes)}` : ''}
          </p>
        </div>
        <Link to="/dashboard" className="btn-ghost">
          Back
        </Link>
      </div>

      {actionError && <Notice tone="error">{actionError}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {isClient && delivery.status === 'bidding' && (
        <section className="card p-5 sm:p-6">
          <BidCarousel deliveryId={delivery._id} bids={bids} onAccepted={bidAccepted} />
          <div className="mt-5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={cancel}
              disabled={Boolean(busy)}
              className="text-sm font-semibold text-rose-600 hover:underline disabled:opacity-50"
            >
              Cancel this delivery
            </button>
          </div>
        </section>
      )}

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
                  {delivery.unlocked && dropoffMaps && (
                    <a href={dropoffMaps} target="_blank" rel="noreferrer" className="text-xs font-semibold text-emerald-700 hover:underline">
                      Open in Maps
                    </a>
                  )}
                </div>
              </div>
            </div>

            {delivery.description && (
              <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">{delivery.description}</p>
            )}

            <dl className="mt-5 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Category</dt>
                <dd className="font-medium text-slate-900">
                  {delivery.parcelCategory ? CATEGORIES[delivery.parcelCategory] : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Weight</dt>
                <dd className="font-medium text-slate-900">{delivery.weightKg ? `${delivery.weightKg} kg` : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Size</dt>
                <dd className="font-medium text-slate-900">{delivery.dimensionsLabel || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Distance</dt>
                <dd className="font-medium text-slate-900">{delivery.distanceKm ? km(delivery.distanceKm) : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Ride time</dt>
                <dd className="font-medium text-slate-900">
                  {delivery.estimatedMinutes ? duration(delivery.estimatedMinutes) : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">
                  {delivery.finalAmount ? 'Agreed' : 'Budget'}
                </dt>
                <dd className="font-medium text-slate-900">
                  {delivery.finalAmount
                    ? money(delivery.finalAmount)
                    : delivery.offeredAmount
                      ? money(delivery.offeredAmount)
                      : 'Open'}
                </dd>
              </div>
            </dl>

            {(delivery.isFragile || delivery.requiresInsulatedBag) && (
              <div className="mt-4 flex flex-wrap gap-2">
                {delivery.isFragile && <Badge tone="amber">Fragile</Badge>}
                {delivery.requiresInsulatedBag && <Badge tone="indigo">Needs insulated box</Badge>}
              </div>
            )}

            {(delivery.pickupPhoto || delivery.dropoffPhoto) && (
              <div className="mt-5 grid grid-cols-2 gap-3">
                {delivery.pickupPhoto && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Pickup proof</p>
                    <DeliveryPhoto id={delivery.pickupPhoto} alt="Parcel at pickup" />
                  </div>
                )}
                {delivery.dropoffPhoto && (
                  <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Drop-off proof</p>
                    <DeliveryPhoto id={delivery.dropoffPhoto} alt="Parcel at drop-off" />
                  </div>
                )}
              </div>
            )}

            {mapMarkers.length > 0 && (
              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                    {showTracking ? 'Live location and road route' : 'Road route'}
                  </h3>
                  <span className="text-xs text-slate-500">
                    {showTracking && delivery.tracking.at ? `Rider updated ${relativeTime(delivery.tracking.at)}` : ''}
                  </span>
                </div>
                <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200">
                  <Suspense fallback={<div className="h-[240px] w-full bg-slate-100" />}>
                    <MapCanvas
                      markers={mapMarkers}
                      routeCoordinates={roadRoute?.coordinates}
                      height={240}
                      zoom={14}
                      showControls
                    />
                  </Suspense>
                </div>
                {routeError && <p className="mt-2 text-xs text-amber-700">{routeError}</p>}
                {['ors', 'osrm'].includes(roadRoute?.source) && (
                  <p className="mt-2 text-xs text-slate-500">
                    {roadRoute.source === 'ors' ? 'Cycling route' : 'Road route'} · {km(roadRoute.distanceKm)} ·
                    {' '}about {duration(roadRoute.minutes)}
                  </p>
                )}
                {roadRoute?.steps?.length > 0 && (
                  <div className="mt-3 rounded-xl bg-slate-50 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Upcoming directions
                    </h4>
                    <ol className="mt-3 space-y-3">
                      {roadRoute.steps.slice(0, 5).map((step, index) => (
                        <li key={`${index}-${step.instruction}`} className="flex items-start gap-3">
                          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-slate-700 ring-1 ring-slate-200">
                            {index + 1}
                          </span>
                          <div>
                            <p className="text-sm font-medium text-slate-800">{step.instruction}</p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {routeDistanceLabel(step.distanceMeters)} ·{' '}
                              {duration(Math.max(1, Math.round(step.durationSeconds / 60)))}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  {mapMarkers.some((marker) => marker.id === 'pickup') && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-brand-500" /> Pickup
                    </span>
                  )}
                  {mapMarkers.some((marker) => marker.id === 'dropoff') && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-ink-900" /> Drop-off
                    </span>
                  )}
                  {showTracking && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-rose-500" /> Rider
                    </span>
                  )}
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${mapMarkers[0].lat}&mlon=${mapMarkers[0].lng}#map=16/${mapMarkers[0].lat}/${mapMarkers[0].lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-auto font-semibold text-brand-700 hover:underline"
                  >
                    Open larger map
                  </a>
                </div>
              </div>
            )}

            {!delivery.unlocked && isRider && (
              <div className="mt-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-200">
                Exact addresses and contact details are hidden. Unlock them once for{' '}
                <strong>{money(fees?.unlock ?? 0.25)}</strong> from your wallet.
              </div>
            )}
          </div>

          {isClient && delivery.status !== 'bidding' && (
            <div className="card p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Bids</h2>
                <span className="text-xs text-slate-500">Final results</span>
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
                            ★ {bid.rider?.rating?.toFixed(1) || '5.0'} ({bid.rider?.ratingCount || 0}) ·{' '}
                            {bid.rider?.totalDeliveries || 0} deliveries
                            {bid.rider?.vehicleType ? ` · ${VEHICLES[bid.rider.vehicleType]}` : ''}
                            {bid.rider?.carrierCapacityKg ? ` · ${bid.rider.carrierCapacityKg} kg` : ''}
                          </p>
                          {bid.etaMinutes && (
                            <p className="text-xs text-slate-500">Promised ETA: {duration(bid.etaMinutes)}</p>
                          )}
                          {bid.message && <p className="mt-1 text-xs text-slate-600">“{bid.message}”</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 sm:flex-col sm:items-end">
                        <p className="text-lg font-bold text-slate-900">{money(bid.amount)}</p>
                        <Badge tone={bid.status === 'accepted' ? 'emerald' : 'slate'}>
                          {bidStatusLabel[bid.status]}
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="space-y-5">
          <div className="card overflow-hidden">
            {delivery.assignedRider && (
              <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">
                  {delivery.assignedRider.name?.charAt(0) || '?'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">{delivery.assignedRider.name}</p>
                  <p className="text-xs text-slate-500">
                    ★ {delivery.assignedRider.rating?.toFixed(1) || '5.0'}
                    {delivery.assignedRider.vehicleType ? ` · ${VEHICLES[delivery.assignedRider.vehicleType]}` : ''}
                    {delivery.assignedRider.totalDeliveries != null
                      ? ` · ${delivery.assignedRider.totalDeliveries} deliveries`
                      : ''}
                  </p>
                </div>
                {delivery.finalAmount ? (
                  <p className="text-lg font-extrabold text-slate-900">{money(delivery.finalAmount)}</p>
                ) : null}
              </div>
            )}

            <div className="p-5">
              <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Delivery progress</h2>
              <ol className="mt-4">
                {steps.map((step, index) => {
                  const done = stepIndex >= index && delivery.status !== 'cancelled';
                  const current = delivery.status === step;
                  return (
                    <li key={step} className="relative flex gap-3 pb-4 last:pb-0">
                      {index < steps.length - 1 && (
                        <span
                          className={`absolute left-[11px] top-6 h-full w-0.5 ${
                            stepIndex > index && delivery.status !== 'cancelled' ? 'bg-brand-500' : 'bg-slate-200'
                          }`}
                        />
                      )}
                      <span
                        className={`relative z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                          done ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {done ? '✓' : index + 1}
                      </span>
                      <span
                        className={`text-sm leading-6 ${
                          current ? 'font-semibold text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        {statusLabel[step]}
                      </span>
                    </li>
                  );
                })}
              </ol>

              {isClient && delivery.otp && (
                <div className="mt-5 rounded-2xl bg-ink-900 p-4 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-brand-200">Handover code</p>
                  <p className="mt-1 font-mono text-3xl font-extrabold tracking-[0.35em] text-white">
                    {delivery.otp}
                  </p>
                  <p className="mt-1 text-[11px] text-white/70">
                    Give this to your rider at drop-off. It confirms the parcel reached you.
                  </p>
                </div>
              )}

              {delivery.status === 'cancelled' && (
                <div className="mt-4">
                  <Notice tone="error">This delivery was cancelled.</Notice>
                </div>
              )}
            </div>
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
                    {delivery.assignedRider.totalDeliveries != null
                      ? ` · ${delivery.assignedRider.totalDeliveries} deliveries`
                      : ''}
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
                  {(user.totalBids || 0) < (fees?.freeBids ?? 20)
                    ? 'Place a bid · no fee'
                    : `Place a bid · ${money(fees?.bid ?? 0.05)} fee`}
                </button>
              )}

              {myBid && (
                <div className="rounded-xl bg-slate-50 p-4 text-sm">
                  <p className="flex items-center justify-between">
                    <span className="text-slate-600">Your bid</span>
                    <span className="font-semibold text-slate-900">{money(myBid.amount)}</span>
                  </p>
                  {myBid.etaMinutes && (
                    <p className="mt-1 flex items-center justify-between">
                      <span className="text-slate-600">Your ETA</span>
                      <span className="font-medium text-slate-900">{duration(myBid.etaMinutes)}</span>
                    </p>
                  )}
                  <p className="mt-1 flex items-center justify-between">
                    <span className="text-slate-600">Status</span>
                    <Badge tone={myBid.status === 'accepted' ? 'emerald' : myBid.status === 'pending' ? 'indigo' : 'slate'}>
                      {bidStatusLabel[myBid.status]}
                    </Badge>
                  </p>
                </div>
              )}

              {assignedToMe && delivery.status === 'assigned' && (
                <>
                  <PhotoCapture
                    deliveryId={delivery._id}
                    kind="pickup"
                    label={delivery.pickupPhoto ? 'Retake pickup photo' : 'Add pickup photo'}
                    onUploaded={(data) => setDelivery(data.delivery)}
                  />
                  <button
                    type="button"
                    onClick={() => advance('picked_up', 'pickup')}
                    disabled={Boolean(busy)}
                    className="btn-primary w-full"
                  >
                    {busy === 'pickup' ? 'Saving…' : 'Mark picked up'}
                  </button>
                </>
              )}

              {assignedToMe && LIVE.includes(delivery.status) && (
                <div className="space-y-3">
                  {nextStopMaps && (
                    <a
                      href={nextStopMaps}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-primary block w-full text-center"
                    >
                      Navigate to {delivery.status === 'assigned' ? 'pickup' : 'drop-off'}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setTrackingOn((current) => !current)}
                    className={`w-full rounded-xl px-4 py-2 text-sm font-semibold ring-1 transition ${
                      trackingOn
                        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                        : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {trackingOn ? 'Live location on — tap to stop' : 'Share live location with the client'}
                  </button>
                </div>
              )}

              {assignedToMe && delivery.status === 'picked_up' && (
                <>
                  <PhotoCapture
                    deliveryId={delivery._id}
                    kind="dropoff"
                    label={delivery.dropoffPhoto ? 'Retake drop-off photo' : 'Add drop-off photo'}
                    onUploaded={(data) => setDelivery(data.delivery)}
                  />
                  <button
                    type="button"
                    onClick={() => advance('in_transit', 'start')}
                    disabled={Boolean(busy)}
                    className="btn-primary w-full"
                  >
                    {busy === 'start' ? 'Starting…' : 'Start the ride'}
                  </button>
                </>
              )}

              {assignedToMe && ['picked_up', 'in_transit'].includes(delivery.status) && (
                <div className="space-y-3">
                  <label className="label" htmlFor="otp">
                    Handover code from the client
                  </label>
                  <input
                    id="otp"
                    value={otpInput}
                    onChange={(event) => setOtpInput(event.target.value.replace(/\D/g, '').slice(0, 4))}
                    inputMode="numeric"
                    className="input text-center font-mono text-2xl tracking-[0.4em]"
                    placeholder="••••"
                    maxLength={4}
                  />
                  <button type="button" onClick={complete} disabled={Boolean(busy)} className="btn-dark w-full">
                    {busy === 'complete' ? 'Saving…' : 'Complete delivery'}
                  </button>
                </div>
              )}

              {assignedToMe && delivery.status === 'delivered' && (
                <Notice tone="success">
                  Delivered. {delivery.commissionCharged ? `${money(delivery.commissionCharged)} commission was deducted from your wallet.` : ''}{' '}
                  The client pays you the agreed price directly.
                </Notice>
              )}

              {assignedToMe && ['assigned', 'picked_up', 'in_transit'].includes(delivery.status) && (
                <button
                  type="button"
                  onClick={() => setSosOpen(true)}
                  className="w-full rounded-xl bg-rose-50 py-2.5 text-sm font-bold text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-100"
                >
                  Emergency SOS
                </button>
              )}
            </div>
          )}

          {isClient && delivery.status === 'delivered' && (
            <div className="card p-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Rate your rider</h2>
              {delivery.rating ? (
                <div className="mt-3 text-sm text-slate-700">
                  <p className="text-lg text-amber-500">{'★'.repeat(delivery.rating.score)}</p>
                  {delivery.rating.comment && <p className="mt-1 text-slate-600">“{delivery.rating.comment}”</p>}
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((score) => (
                      <button
                        key={score}
                        type="button"
                        onClick={() => rate(score)}
                        disabled={ratingBusy}
                        className="text-2xl text-amber-400 transition hover:scale-110 disabled:opacity-50"
                        aria-label={`${score} star${score === 1 ? '' : 's'}`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                  <input
                    value={ratingComment}
                    onChange={(event) => setRatingComment(event.target.value)}
                    className="input"
                    placeholder="Optional note about the rider"
                    maxLength={300}
                  />
                  <p className="text-xs text-slate-500">Tap a star to submit.</p>
                </div>
              )}
            </div>
          )}

          {isRider && assignedToMe && delivery.status === 'delivered' && (
            <div className="card p-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">Rate your client</h2>
              {delivery.clientRating ? (
                <div className="mt-3 text-sm text-slate-700">
                  <p className="text-lg text-amber-500">{'★'.repeat(delivery.clientRating.score)}</p>
                  {delivery.clientRating.comment && (
                    <p className="mt-1 text-slate-600">“{delivery.clientRating.comment}”</p>
                  )}
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((score) => (
                      <button
                        key={score}
                        type="button"
                        onClick={() => rate(score)}
                        disabled={ratingBusy}
                        className="text-2xl text-amber-400 transition hover:scale-110 disabled:opacity-50"
                        aria-label={`${score} star${score === 1 ? '' : 's'}`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                  <input
                    value={ratingComment}
                    onChange={(event) => setRatingComment(event.target.value)}
                    className="input"
                    placeholder="Optional note about the client"
                    maxLength={300}
                  />
                  <p className="text-xs text-slate-500">Tap a star to submit.</p>
                </div>
              )}
            </div>
          )}

          {isClient && delivery.finalAmount && ['assigned', 'picked_up', 'in_transit', 'delivered'].includes(delivery.status) && (
            <StatCard
              label="Agreed price"
              value={money(delivery.finalAmount)}
              hint="Pay your rider directly on delivery"
            />
          )}
        </div>
      </div>

      <Modal
        open={sosOpen}
        onClose={() => setSosOpen(false)}
        title="Emergency SOS"
        description="Only use this if you feel unsafe. Your last shared location and the delivery details are logged for the operations team."
      >
        <div className="space-y-3">
          <button type="button" onClick={sendSos} disabled={busy === 'sos'} className="btn-danger w-full">
            {busy === 'sos' ? 'Sending…' : 'Send SOS now'}
          </button>
          <button type="button" onClick={() => setSosOpen(false)} className="btn-ghost w-full">
            Cancel
          </button>
        </div>
      </Modal>

      <BidModal
        job={delivery}
        open={bidOpen}
        onClose={() => setBidOpen(false)}
        onDone={(bid) => {
          setMyBid({ _id: bid._id, amount: bid.amount, etaMinutes: bid.etaMinutes, status: 'pending' });
          load();
        }}
      />
    </div>
  );
}
