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
  VEHICLES,
} from '../lib/format';

const mapCoordinates = (stop) => {
  if (stop?.coordinates?.length !== 2) return null;
  const [lng, lat] = stop.coordinates;
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return null;
  return { lat: Number(lat), lng: Number(lng) };
};

const routeQuery = (stop) => {
  const coordinates = mapCoordinates(stop);
  if (!coordinates) return null;
  const { lat, lng } = coordinates;
  const isApple =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return isApple
    ? `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving&dir_action=navigate`;
};

const googleMapsQuery = (stop) => {
  const coordinates = mapCoordinates(stop);
  if (!coordinates) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${coordinates.lat},${coordinates.lng}&travelmode=driving&dir_action=navigate`;
};

const wazeQuery = (stop) => {
  const coordinates = mapCoordinates(stop);
  if (!coordinates) return null;
  return `https://waze.com/ul?ll=${coordinates.lat}%2C${coordinates.lng}&navigate=yes`;
};

const routeDistanceLabel = (distanceMeters) =>
  distanceMeters >= 1000 ? km(distanceMeters / 1000) : `${Math.round(distanceMeters / 10) * 10} m`;

const routeProgress = (position, coordinates) => {
  if (!position || !Array.isArray(coordinates) || coordinates.length < 2) return null;
  const metersPerDegree = 111320;
  const cosine = Math.cos((position.lat * Math.PI) / 180);
  let distanceAlong = 0;
  let nearestDistance = Infinity;
  let nearestProgress = 0;

  for (let index = 1; index < coordinates.length; index += 1) {
    const [startLng, startLat] = coordinates[index - 1];
    const [endLng, endLat] = coordinates[index];
    const startX = (startLng - position.lng) * metersPerDegree * cosine;
    const startY = (startLat - position.lat) * metersPerDegree;
    const endX = (endLng - position.lng) * metersPerDegree * cosine;
    const endY = (endLat - position.lat) * metersPerDegree;
    const deltaX = endX - startX;
    const deltaY = endY - startY;
    const segmentLength = Math.hypot(deltaX, deltaY);
    if (!Number.isFinite(segmentLength)) continue;

    const fraction = segmentLength
      ? Math.min(1, Math.max(0, -(startX * deltaX + startY * deltaY) / (segmentLength ** 2)))
      : 0;
    const offsetX = startX + fraction * deltaX;
    const offsetY = startY + fraction * deltaY;
    const distanceToSegment = Math.hypot(offsetX, offsetY);

    if (distanceToSegment < nearestDistance) {
      nearestDistance = distanceToSegment;
      nearestProgress = distanceAlong + segmentLength * fraction;
    }
    distanceAlong += segmentLength;
  }

  return { distanceAlongMeters: nearestProgress, distanceFromRouteMeters: nearestDistance };
};

const nextRouteStep = (steps, distanceAlongMeters) => {
  if (!steps?.length) return null;
  let traversedMeters = 0;
  for (const step of steps) {
    const distanceMeters = Math.max(0, Number(step.distanceMeters) || 0);
    if (distanceAlongMeters < traversedMeters + distanceMeters) {
      return {
        step,
        distanceToStepEndMeters: traversedMeters + distanceMeters - distanceAlongMeters,
      };
    }
    traversedMeters += distanceMeters;
  }
  const step = steps[steps.length - 1];
  return { step, distanceToStepEndMeters: 0 };
};

const gpsErrorMessage = (error) => {
  if (error.code === 1) return 'Location permission is blocked. Allow it in your browser or phone settings, then retry.';
  if (error.code === 2) return 'The phone could not get a GPS fix. Turn on location services or move to an open area.';
  if (error.code === 3) return 'GPS timed out. Keep the app open and retry in an open area.';
  return 'Could not read the phone location. Check location services and retry.';
};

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
  const [riderGps, setRiderGps] = useState(null);
  const [gpsRetry, setGpsRetry] = useState(0);
  const [gpsStatus, setGpsStatus] = useState('');
  const [navigationActive, setNavigationActive] = useState(false);
  const [followRider, setFollowRider] = useState(true);
  const [roadRoute, setRoadRoute] = useState(null);
  const [routeError, setRouteError] = useState('');
  const [ratingComment, setRatingComment] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);
  const trackingRef = useRef(null);
  const lastLocationSentAt = useRef(0);

  const isClient = user?.role === 'client';
  const isRider = user?.role === 'rider';
  trackingRef.current = delivery?.tracking || null;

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
    if (assignedToMe && delivery && LIVE.includes(delivery.status)) {
      setTrackingOn(true);
      setFollowRider(true);
      setGpsStatus('Waiting for a GPS fix before sharing your location.');
      return;
    }
    setTrackingOn(false);
    setNavigationActive(false);
  }, [assignedToMe, delivery?._id, delivery?.status]);

  useEffect(() => {
    if (!delivery || !LIVE.includes(delivery.status) || (!isClient && !assignedToMe)) {
      setRoadRoute(null);
      setRouteError('');
      return undefined;
    }

    const destination = isRider && delivery.status === 'assigned' ? 'pickup' : 'dropoff';
    let cancelled = false;
    let pending = false;
    const loadRoute = () => {
      const origin = isRider ? trackingRef.current : trackingRef.current || user.location;
      const params =
        isRider && origin && Number.isFinite(Number(origin.lat)) && Number.isFinite(Number(origin.lng))
          ? { lat: Number(origin.lat), lng: Number(origin.lng) }
          : undefined;

      if (isRider && !params) {
        setRoadRoute(null);
        setRouteError('Waiting for a shared GPS fix to plan a road route to the next stop.');
        return;
      }

      if (pending) return;
      pending = true;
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
        })
        .finally(() => {
          pending = false;
        });
    };

    loadRoute();
    const timer = isRider ? setInterval(loadRoute, 30000) : null;

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [
    assignedToMe,
    delivery?.status,
    id,
    isClient,
    isRider,
    user.location?.lat,
    user.location?.lng,
  ]);

  // Live sharing only runs for this rider's active delivery and stops on terminal status.
  useEffect(() => {
    if (!trackingOn || !assignedToMe) return undefined;
    if (!delivery || !['assigned', 'picked_up', 'in_transit'].includes(delivery.status)) return undefined;
    if (!navigator.geolocation) {
      setGpsStatus('This browser cannot read your location. Use an external maps app for guidance.');
      setTrackingOn(false);
      return undefined;
    }

    setGpsStatus('Waiting for a GPS fix before sharing your location.');
    const watchId = navigator.geolocation.watchPosition(
      async (position) => {
        const accuracyMeters = Number.isFinite(position.coords.accuracy)
          ? Math.max(0, position.coords.accuracy)
          : null;
        const fix = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracyMeters,
          at: new Date().toISOString(),
        };
        setRiderGps(fix);

        if (Date.now() - lastLocationSentAt.current < 15000) return;
        lastLocationSentAt.current = Date.now();
        try {
          const { data } = await api.post(`/deliveries/${id}/location`, {
            lat: fix.lat,
            lng: fix.lng,
            accuracyMeters,
          });
          setDelivery((current) => (current ? { ...current, tracking: data.tracking } : current));
          setGpsStatus(
            accuracyMeters == null
              ? 'Live location is sharing with the client.'
              : `Live location shared · GPS accuracy ±${Math.round(accuracyMeters)} m.`
          );
        } catch (err) {
          setGpsStatus(`GPS is available, but sharing failed: ${errorMessage(err, 'check your connection')}`);
        }
      },
      (error) => {
        setGpsStatus(gpsErrorMessage(error));
        setTrackingOn(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [trackingOn, gpsRetry, assignedToMe, delivery?.status, id]);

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
    if (!window.confirm('Cancel this delivery? The assigned rider will be notified.')) return;
    run('cancel', async () => {
      await api.patch(`/deliveries/${id}`, { status: 'cancelled' });
      navigate('/dashboard');
    });
  };

  const cancelAssignment = () => {
    if (!window.confirm('Cancel your accepted delivery? The client will be notified and bidding will reopen.')) return;
    run('cancel-assignment', async () => {
      const { data } = await api.post(`/deliveries/${id}/cancel-assignment`);
      setDelivery(data.delivery);
      setMyBid((current) => (current ? { ...current, status: 'withdrawn', canReshow: false } : current));
      setNotice('You cancelled before pickup. The client was notified and bidding has reopened.');
      setTrackingOn(false);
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

  const stopFollowing = useCallback(() => setFollowRider(false), []);
  const resumeFollowing = useCallback(() => setFollowRider(true), []);
  const startNavigation = () => {
    setNavigationActive(true);
    setFollowRider(true);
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
  const dropoffMaps = routeQuery(delivery.dropoff?.coordinates ? delivery.dropoff : null);
  const clientPhone = delivery.client?.phone;
  const riderPhone = delivery.assignedRider?.phone;
  const showTracking = delivery.tracking && LIVE.includes(delivery.status);
  const nextStop = delivery.status === 'assigned' ? delivery.pickup : delivery.dropoff;
  const nextStopGoogleMaps = googleMapsQuery(nextStop);
  const nextStopWaze = wazeQuery(nextStop);
  const nextStopLabel = delivery.status === 'assigned' ? 'pickup' : 'drop-off';
  const liveRiderLocation =
    isRider && assignedToMe ? riderGps || delivery.tracking : showTracking ? delivery.tracking : null;
  const currentRouteProgress = routeProgress(liveRiderLocation, roadRoute?.coordinates);
  const upcomingStep = currentRouteProgress
    ? nextRouteStep(roadRoute?.steps, currentRouteProgress.distanceAlongMeters)
    : null;
  const remainingMinutes =
    roadRoute?.minutes && roadRoute.distanceKm
      ? Math.max(
          1,
          Math.round(
            roadRoute.minutes *
              (currentRouteProgress
                ? Math.max(0, 1 - currentRouteProgress.distanceAlongMeters / (roadRoute.distanceKm * 1000))
                : 1)
          )
        )
      : roadRoute?.minutes;
  const offRouteDistance =
    currentRouteProgress &&
    liveRiderLocation?.accuracyMeters != null &&
    liveRiderLocation.accuracyMeters <= 100 &&
    currentRouteProgress.distanceFromRouteMeters > Math.max(100, liveRiderLocation.accuracyMeters * 2)
      ? currentRouteProgress.distanceFromRouteMeters
      : null;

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
  if (liveRiderLocation) {
    mapMarkers.push({
      id: 'rider',
      lat: liveRiderLocation.lat,
      lng: liveRiderLocation.lng,
      tone: 'rose',
      label: 'R',
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{delivery.title}</h1>
            <Badge tone={statusTone[delivery.status]}>{statusLabel[delivery.status]}</Badge>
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
          <BidCarousel deliveryId={delivery._id} bids={bids} onAccepted={bidAccepted} onDeclined={load} />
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

      {isClient && delivery.status === 'assigned' && (
        <section className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-slate-900">Need to cancel?</h2>
            <p className="mt-1 text-sm text-slate-600">You can cancel until the rider marks the delivery as picked up.</p>
          </div>
          <button
            type="button"
            onClick={cancel}
            disabled={Boolean(busy)}
            className="rounded-xl border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          >
            Cancel delivery
          </button>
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
                  {delivery.pickup?.contactName && (
                    <p className="mt-1 text-xs text-slate-600">Contact: {delivery.pickup.contactName}</p>
                  )}
                  {delivery.pickup?.contactPhone && (
                    <a href={`tel:${delivery.pickup.contactPhone}`} className="block text-xs font-semibold text-emerald-700">
                      {delivery.pickup.contactPhone}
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
                  {delivery.dropoff?.contactName && (
                    <p className="mt-1 text-xs text-slate-600">Contact: {delivery.dropoff.contactName}</p>
                  )}
                  {delivery.dropoff?.contactPhone && (
                    <a href={`tel:${delivery.dropoff.contactPhone}`} className="block text-xs font-semibold text-emerald-700">
                      {delivery.dropoff.contactPhone}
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
              {!['food', 'medicine'].includes(delivery.parcelCategory) && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-slate-400">Weight</dt>
                  <dd className="font-medium text-slate-900">{delivery.weightKg ? `${delivery.weightKg} kg` : '—'}</dd>
                </div>
              )}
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
                  {delivery.finalAmount != null ? 'Agreed price' : 'Starting fare'}
                </dt>
                <dd className="font-medium text-slate-900">
                  {delivery.finalAmount != null
                    ? money(delivery.finalAmount)
                    : delivery.startingFare != null
                      ? money(delivery.startingFare)
                      : delivery.offeredAmount != null
                        ? money(delivery.offeredAmount)
                        : '—'}
                </dd>
              </div>
            </dl>

            {delivery.parcelCategory === 'food' && (
              <div className="mt-4 rounded-2xl bg-amber-50 p-4 text-sm">
                <p className="font-semibold text-amber-950">
                  {delivery.foodOrderMode === 'rider_purchase' ? 'Rider purchase' : 'Ready-order pickup'}
                </p>
                <p className="mt-1 text-amber-900">Outlet: {delivery.foodOutletName || '—'}</p>
                {delivery.foodItems && <p className="mt-2 whitespace-pre-wrap text-amber-900">{delivery.foodItems}</p>}
                <p className="mt-2 text-xs text-amber-800">
                  Food costs are paid to the outlet directly, outside BikeCourier.
                </p>
              </div>
            )}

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
                    {liveRiderLocation ? 'Live location and road route' : 'Road route'}
                  </h3>
                  <span className="text-xs text-slate-500">
                    {liveRiderLocation && delivery.tracking?.at
                      ? `Rider updated ${relativeTime(delivery.tracking.at)}${
                          delivery.tracking?.accuracyMeters != null
                            ? ` · ${
                                delivery.tracking.accuracyMeters > 100 ? 'low GPS accuracy' : 'GPS'
                              } ±${Math.round(delivery.tracking.accuracyMeters)} m`
                            : ''
                        }`
                      : ''}
                  </span>
                </div>
                <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200">
                  <Suspense fallback={<div className="h-[240px] w-full bg-slate-100" />}>
                    <MapCanvas
                      markers={mapMarkers}
                      routeCoordinates={roadRoute?.coordinates}
                      center={
                        liveRiderLocation
                          ? [liveRiderLocation.lat, liveRiderLocation.lng]
                          : undefined
                      }
                      height={240}
                      zoom={14}
                      showControls
                      location={liveRiderLocation}
                      locationAccuracy={liveRiderLocation?.accuracyMeters}
                      fitBounds={!(isRider && assignedToMe && liveRiderLocation)}
                      followLocation={isRider && assignedToMe && Boolean(liveRiderLocation) && followRider}
                      onLocate={resumeFollowing}
                      onMapDrag={stopFollowing}
                    />
                  </Suspense>
                </div>
                {routeError && <p className="mt-2 text-xs text-amber-700">{routeError}</p>}
                {roadRoute?.source === 'osrm' && (
                  <p className="mt-2 text-xs text-slate-500">
                    General road route · not motorcycle-specific · {km(roadRoute.distanceKm)} ·{' '}
                    about {duration(roadRoute.minutes)}
                  </p>
                )}
                {isRider && assignedToMe && LIVE.includes(delivery.status) && navigationActive && (
                  <div className="mt-3 rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                      Next · {nextStopLabel}
                    </p>
                    <p className="mt-1 text-base font-bold text-slate-900">
                      {upcomingStep?.step.instruction ||
                        (roadRoute?.source === 'osrm'
                          ? 'Follow the highlighted road to the next stop.'
                          : roadRoute?.source === 'estimate'
                            ? 'Turn-by-turn road guidance is unavailable. Use an external maps app for directions.'
                            : 'Waiting for a route and GPS fix…')}
                    </p>
                    {upcomingStep && (
                      <p className="mt-1 text-sm text-slate-700">
                        {routeDistanceLabel(upcomingStep.distanceToStepEndMeters)} to the next instruction
                      </p>
                    )}
                    {remainingMinutes && (
                      <p className="mt-1 text-sm text-slate-700">
                        Estimated ETA: about {duration(remainingMinutes)} to {nextStopLabel}
                      </p>
                    )}
                    {offRouteDistance != null && (
                      <p role="status" className="mt-2 text-xs font-semibold text-amber-800">
                        You appear about {routeDistanceLabel(offRouteDistance)} from this route. Check the
                        map or recalculate with an external navigation app.
                      </p>
                    )}
                    <p className="mt-2 text-[11px] text-slate-600">
                      Directions use a general road profile, not a motorcycle-specific profile. Follow local
                      signs and road conditions.
                    </p>
                  </div>
                )}
                {roadRoute?.steps?.length > 0 && (
                  <div className="mt-3 rounded-xl bg-slate-50 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      {navigationActive && isRider && assignedToMe ? 'Route directions' : 'Upcoming directions'}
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
                  {liveRiderLocation && (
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
                Exact route addresses are hidden. Unlock them once for{' '}
                <strong>{money(fees?.unlock ?? 0.25)}</strong> from your wallet.
                Stop contact numbers remain private until the client assigns the delivery to you.
              </div>
            )}
            {delivery.unlocked && isRider && !assignedToMe && delivery.status === 'bidding' && (
              <p className="mt-3 text-xs text-slate-500">
                Stop contact numbers are shown only to the client and assigned rider.
              </p>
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
                      <div className="flex min-w-0 items-center gap-3">
                        {bid.rider?.profilePhoto ? (
                          <DeliveryPhoto
                            id={bid.rider.profilePhoto}
                            alt={`${bid.rider.name} rider photo`}
                            className="h-12 w-12 shrink-0 rounded-full"
                          />
                        ) : (
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-700">
                            {bid.rider?.name?.charAt(0) || '?'}
                          </span>
                        )}
                        <div>
                          <p className="font-semibold text-slate-900">{bid.rider?.name || 'Rider'}</p>
                          <p className="text-xs text-slate-500">
                            ★ {bid.rider?.rating?.toFixed(1) || '5.0'} ({bid.rider?.ratingCount || 0}) ·{' '}
                            {bid.rider?.totalDeliveries || 0} deliveries
                            {bid.rider?.vehicleType ? ` · ${VEHICLES[bid.rider.vehicleType]}` : ''}
                            {bid.rider?.carrierCapacityKg ? ` · ${bid.rider.carrierCapacityKg} kg` : ''}
                          </p>
                          {bid.rider?.verified && (
                            <p className="mt-1 text-xs font-semibold text-emerald-700">
                              Verified · {bid.rider.vehicleRegistration || 'Bike plate not applicable'}
                            </p>
                          )}
                          {bid.rider?.bikeFeatures?.length > 0 && (
                            <p className="mt-1 text-xs text-slate-500">
                              Bike features: {bid.rider.bikeFeatures.join(', ').replace(/_/g, ' ')}
                            </p>
                          )}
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
                {delivery.assignedRider.profilePhoto ? (
                  <DeliveryPhoto
                    id={delivery.assignedRider.profilePhoto}
                    alt={`${delivery.assignedRider.name} rider photo`}
                    className="h-12 w-12 shrink-0 rounded-full"
                  />
                ) : (
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">
                    {delivery.assignedRider.name?.charAt(0) || '?'}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">{delivery.assignedRider.name}</p>
                  <p className="text-xs text-slate-500">
                    ★ {delivery.assignedRider.rating?.toFixed(1) || '5.0'}
                    {delivery.assignedRider.vehicleType ? ` · ${VEHICLES[delivery.assignedRider.vehicleType]}` : ''}
                    {delivery.assignedRider.totalDeliveries != null
                      ? ` · ${delivery.assignedRider.totalDeliveries} deliveries`
                      : ''}
                  </p>
                  {delivery.assignedRider.verified && (
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Verified · {delivery.assignedRider.vehicleRegistration || 'Bike plate not applicable'}
                    </p>
                  )}
                  {delivery.assignedRider.bikeFeatures?.length > 0 && (
                    <p className="mt-1 text-xs text-slate-500">
                      Bike features: {delivery.assignedRider.bikeFeatures.join(', ').replace(/_/g, ' ')}
                    </p>
                  )}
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
              {delivery.status === 'expired' && (
                <div className="mt-4">
                  <Notice tone="warning">The 15-minute bidding window ended. Post a new delivery to request fresh offers.</Notice>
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
                  The contact phone is shown to the client and the assigned rider only.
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
                  <button
                    type="button"
                    onClick={() => cancelAssignment()}
                    disabled={Boolean(busy)}
                    className="w-full rounded-xl border border-rose-200 px-4 py-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    {busy === 'cancel-assignment' ? 'Reopening delivery…' : 'Cancel accepted delivery'}
                  </button>
                </>
              )}

              {assignedToMe && LIVE.includes(delivery.status) && (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-bold text-slate-900">
                        Live location {trackingOn ? 'sharing is on' : 'sharing is paused'}
                      </p>
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          trackingOn ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                    <p role="status" aria-live="polite" className="mt-1 text-xs text-slate-600">
                      {gpsStatus || 'Waiting for GPS status…'}
                    </p>
                    {riderGps?.accuracyMeters != null && (
                      <p
                        className={`mt-1 text-xs ${
                          riderGps.accuracyMeters > 100 ? 'font-semibold text-amber-800' : 'text-slate-600'
                        }`}
                      >
                        Device GPS accuracy ±{Math.round(riderGps.accuracyMeters)} m
                        {riderGps.accuracyMeters > 100 ? ' · low accuracy; move to an open area' : ''}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-slate-600">
                      Last shared with the client:{' '}
                      {delivery.tracking?.at ? relativeTime(delivery.tracking.at) : 'not shared yet'}
                    </p>
                    <p className="mt-2 text-[11px] leading-5 text-slate-500">
                      Keep this page open for reliable sharing. A PWA may pause location updates when it is
                      backgrounded or the phone is locked.
                    </p>
                    {!trackingOn && (
                      <button
                        type="button"
                        onClick={() => {
                          lastLocationSentAt.current = 0;
                          setGpsRetry((current) => current + 1);
                          setTrackingOn(true);
                        }}
                        className="mt-3 text-xs font-bold text-emerald-700 hover:underline"
                      >
                        Retry GPS and location sharing
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => (navigationActive ? setNavigationActive(false) : startNavigation())}
                    className={navigationActive ? 'btn-ghost w-full' : 'btn-primary w-full'}
                  >
                    {navigationActive
                      ? 'Stop in-app guidance'
                      : `Navigate to ${nextStopLabel}`}
                  </button>
                  {(nextStopGoogleMaps || nextStopWaze) && (
                    <div className="grid grid-cols-2 gap-2">
                      {nextStopGoogleMaps && (
                        <a
                          href={nextStopGoogleMaps}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-ghost text-center"
                        >
                          Google Maps
                        </a>
                      )}
                      {nextStopWaze && (
                        <a
                          href={nextStopWaze}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-ghost text-center"
                        >
                          Waze
                        </a>
                      )}
                    </div>
                  )}
                  {navigationActive && !liveRiderLocation?.accuracyMeters && (
                    <p className="text-xs text-amber-800">
                      Turn on location permission and retry to show your live position and next-turn progress.
                    </p>
                  )}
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

              {assignedToMe && delivery.status === 'in_transit' && (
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
        existingBid={myBid}
        onDone={(bid) => {
          setMyBid({ _id: bid._id, amount: bid.amount, etaMinutes: bid.etaMinutes, status: 'pending' });
          load();
        }}
      />
    </div>
  );
}
