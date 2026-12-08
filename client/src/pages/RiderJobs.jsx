import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import BidModal from '../components/BidModal';
import DeliveryCard from '../components/DeliveryCard';
import { Notice } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { money, statusLabel, VEHICLES } from '../lib/format';
import useSystemTheme from '../lib/useSystemTheme';

const MapCanvas = lazy(() => import('../components/MapCanvas'));

const RADIUS_OPTIONS = [3, 5, 8, 12, 20];

function LocateIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-5 w-5" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
    </svg>
  );
}

export default function RiderJobs() {
  const darkTheme = useSystemTheme();
  const { user, wallet, fees, updateProfile, refresh } = useAuth();
  const [jobs, setJobs] = useState([]);
  const [active, setActive] = useState(null);
  const [returnTrip, setReturnTrip] = useState(null);
  const [radius, setRadius] = useState(fees?.defaultRadiusKm || 8);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [bidJob, setBidJob] = useState(null);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState('');
  const [reshowBusy, setReshowBusy] = useState('');
  const requestInFlight = useRef(false);

  const locationAge = user?.lastLocationUpdate
    ? Date.now() - new Date(user.lastLocationUpdate).getTime()
    : Infinity;
  const hasRecentLocation = Boolean(user?.location) && locationAge < 15 * 60 * 1000;
  const locKey = hasRecentLocation
    ? `${user.location.lat},${user.location.lng}:${user.lastLocationUpdate}`
    : 'none';
  const position = hasRecentLocation
    ? { lat: Number(user.location.lat), lng: Number(user.location.lng) }
    : null;

  const load = useCallback(async () => {
    if (requestInFlight.current) return;
    if (user?.riderVerification?.status !== 'verified') {
      setLoading(false);
      return;
    }
    requestInFlight.current = true;
    try {
      setError('');
      const params = { radiusKm: radius };
      if (hasRecentLocation) {
        params.lat = user.location.lat;
        params.lng = user.location.lng;
      }
      const { data } = await api.get('/deliveries/nearby', { params });
      setJobs(data.deliveries || []);
      setReturnTrip(data.returnTrip || null);

      const { data: activeData } = await api.get('/deliveries/active/mine');
      setActive(activeData.delivery || null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load live jobs.'));
    } finally {
      setLoading(false);
      requestInFlight.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radius, locKey, user?.riderVerification?.status]);

  useEffect(() => {
    if (user?.riderVerification?.status !== 'verified') return undefined;
    load();
    const refreshWhenActive = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) load();
    };
    const timer = setInterval(refreshWhenActive, 6000);
    window.addEventListener('focus', refreshWhenActive);
    window.addEventListener('online', refreshWhenActive);
    document.addEventListener('visibilitychange', refreshWhenActive);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refreshWhenActive);
      window.removeEventListener('online', refreshWhenActive);
      document.removeEventListener('visibilitychange', refreshWhenActive);
    };
  }, [load, user?.riderVerification?.status]);

  useEffect(() => {
    if (user?.role !== 'rider' || user.riderVerification?.status === 'verified') return undefined;
    const refreshStatus = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) refresh();
    };
    const timer = setInterval(refreshStatus, 15000);
    window.addEventListener('focus', refreshStatus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refreshStatus);
    };
  }, [refresh, user?.role, user?.riderVerification?.status]);

  const markers = useMemo(() => {
    const pins = [];
    if (position) pins.push({ id: 'me', ...position, tone: 'brand', label: 'You' });
    jobs.forEach((job) => {
      const [lng, lat] = job.pickup?.coordinates || [];
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        pins.push({ id: job._id, lat, lng, tone: 'ink', label: job.title });
      }
    });
    return pins;
  }, [jobs, position?.lat, position?.lng]);

  const shareLocation = () => {
    if (!navigator.geolocation) {
      setNotice('This browser cannot share a location.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (next) => {
        try {
          await updateProfile({
            location: { lat: next.coords.latitude, lng: next.coords.longitude },
          });
          setNotice('Location saved. Jobs are now sorted by distance.');
        } catch (err) {
          setNotice(errorMessage(err, 'Could not save your location.'));
        } finally {
          setLocating(false);
        }
      },
      () => {
        setNotice('Location permission was declined.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const toggleAvailable = async () => {
    try {
      await updateProfile({ isAvailable: !user.isAvailable });
    } catch (err) {
      setNotice(errorMessage(err, 'Could not update availability.'));
    }
  };

  const reshow = async (job) => {
    setReshowBusy(job._id);
    setNotice('');
    try {
      const { data } = await api.post(`/deliveries/${job._id}/bids/${job.myBid._id}/reshow`);
      setJobs((current) =>
        current.map((item) => (item._id === job._id ? { ...item, myBid: data.bid } : item))
      );
      setNotice('Your offer is back in the client’s queue for another 30-second display.');
    } catch (err) {
      setNotice(errorMessage(err, 'Could not ask to be shown again.'));
    } finally {
      setReshowBusy('');
    }
  };

  const freeLeft = Math.max(0, (fees?.freeBids ?? 20) - (user.totalBids || 0));

  if (user?.riderVerification?.status !== 'verified') {
    return (
      <div className="grid h-full place-items-center bg-[#101114] p-6 text-white">
        <div className="max-w-md rounded-3xl border border-white/10 bg-[#17181c] p-7 text-center shadow-xl">
          <span className="text-4xl" aria-hidden="true">🛡️</span>
          <h1 className="mt-4 text-xl font-bold">Waiting for rider verification</h1>
          <p className="mt-2 text-sm leading-relaxed text-gray-300">
            {user?.riderVerification?.status === 'rejected'
              ? `Your details need an update. ${user.riderVerification.rejectionReason || ''}`
              : 'Submit your rider details and wait for admin approval. The job feed will be available after verification.'}
          </p>
          <Link to="/rider/verification" className="mt-5 inline-flex rounded-xl bg-brand-500 px-5 py-3 text-sm font-bold text-ink-900">
            {user?.riderVerification?.status === 'pending' ? 'Check status' : 'Complete verification'}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rider-jobs-map relative h-full w-full overflow-hidden bg-[#101114] text-white">
      <div className="absolute inset-0 z-0">
        <Suspense fallback={<div className="map-loading-surface h-full w-full bg-[#101114]" />}>
          <MapCanvas
            markers={markers}
            center={position ? [position.lat, position.lng] : undefined}
            zoom={14}
            radiusKm={position ? radius : undefined}
            location={position}
            showControls
            className="h-full w-full rider-dark-map"
          />
        </Suspense>
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-40 p-3 sm:p-4">
        <div className="map-chrome pointer-events-auto mx-auto flex max-w-md items-center gap-2 rounded-3xl border border-white/10 bg-[#17181c]/95 p-2 shadow-float backdrop-blur-xl lg:ml-4 lg:mr-auto lg:max-w-xl">
          <button
            type="button"
            onClick={toggleAvailable}
            className={`flex items-center gap-2 rounded-2xl px-3 py-2 text-xs font-bold transition ${
              user.isAvailable ? 'bg-brand-500/15 text-brand-200' : 'bg-white/10 text-gray-300'
            }`}
            title="Toggle availability"
          >
            <span
              className={`h-2 w-2 rounded-full ${user.isAvailable ? 'bg-brand-500' : 'bg-gray-500'}`}
            />
            {user.isAvailable ? 'Online' : 'Offline'}
          </button>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">
              {loading ? 'Finding deliveries…' : `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} nearby`}
            </p>
            <p className="truncate text-[11px] text-gray-400">
              {position
                ? `Within ${radius} km of you`
                : user.location
                  ? 'Saved location is old; share your current location'
                  : 'Share your location for closer jobs'}
            </p>
          </div>

          <label className="sr-only" htmlFor="radius">
            Search radius
          </label>
          <select
            id="radius"
            value={radius}
            onChange={(event) => setRadius(Number(event.target.value))}
            className="map-control rounded-2xl bg-white/10 px-2.5 py-2 text-xs font-semibold text-gray-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
          >
            {RADIUS_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option} km
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={shareLocation}
            disabled={locating}
            className="map-control grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white shadow-sm transition active:scale-95 disabled:opacity-60"
            aria-label={position ? 'Update my location' : 'Share my location'}
            title={position ? 'Update my location' : 'Share my location'}
          >
            {locating ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            ) : (
              <LocateIcon />
            )}
          </button>
        </div>

        {notice && (
          <div className="pointer-events-auto mx-auto mt-2 max-w-md lg:ml-4 lg:mr-auto lg:max-w-xl">
            <Notice tone="info">{notice}</Notice>
          </div>
        )}
      </div>

      <div className="absolute inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 lg:inset-x-auto lg:bottom-[calc(4.25rem+env(safe-area-inset-bottom))] lg:left-auto lg:right-4 lg:top-4 lg:w-[25rem]">
        <div className="map-sheet mx-auto flex h-[50dvh] max-h-[50dvh] w-full animate-sheet-up flex-col rounded-t-3xl border border-white/10 bg-[#121316] text-white shadow-sheet lg:h-full lg:max-h-none lg:rounded-3xl">
          <div className="flex justify-center pt-2.5 lg:hidden">
            <div className="h-1 w-10 rounded-full bg-gray-600" />
          </div>

          <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-3">
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">Nearby deliveries</h1>
              <p className="mt-0.5 text-[11px] text-gray-400">
                {VEHICLES[user.vehicleType] || 'Motorbike'} · carries up to {user.carrierCapacityKg ?? 5} kg
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="rounded-full bg-brand-500/15 px-2.5 py-1 text-[11px] font-bold text-brand-200">
                {jobs.length} live
              </span>
              <Link to="/wallet" className="text-[11px] font-semibold text-gray-400 hover:text-white">
                {money(wallet.balance, wallet.currency)} balance
              </Link>
            </div>
          </div>

          {active && (
            <div className="px-4 pb-3">
              <div className="map-delivery-card rounded-2xl border border-white/[0.06] bg-[#1c1d21] p-4 text-white shadow-card">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-200">Active delivery</p>
                  <p className="mt-1 truncate text-sm font-semibold">{active.title}</p>
                  <p className="mt-0.5 text-[11px] text-white/70">
                    {statusLabel[active.status]}
                    {active.finalAmount ? ` · ${money(active.finalAmount)}` : ''}
                  </p>
                </div>
                <Link
                  to={`/deliveries/${active._id}`}
                  className="mt-3 block rounded-xl bg-brand-500 py-2.5 text-center text-xs font-bold text-ink-900 active:scale-[.98]"
                >
                  Continue delivery
                </Link>
              </div>
            </div>
          )}

          {error && (
            <div className="px-4 pb-3">
              <Notice tone="error">{error}</Notice>
            </div>
          )}

          {jobs.filter((job) => job.myBid?.canReshow).map((job) => (
            <div key={`reshow-${job._id}`} className="mx-4 mb-3 rounded-2xl border border-brand-500/30 bg-brand-500/10 p-4">
              <p className="text-sm font-semibold text-white">The client has not accepted your offer yet.</p>
              <p className="mt-1 text-xs text-gray-300">You can ask to be shown once more for 30 seconds.</p>
              <button
                type="button"
                onClick={() => reshow(job)}
                disabled={!user.isAvailable || Boolean(reshowBusy)}
                className="mt-3 w-full rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-bold text-ink-900 disabled:opacity-50"
              >
                {reshowBusy === job._id
                  ? 'Sending…'
                  : !user.isAvailable
                    ? 'Go online to show again'
                    : 'Show me again'}
              </button>
            </div>
          ))}

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4">
            {loading ? (
              <div className="flex items-center justify-center gap-3 py-10 text-sm text-gray-400">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-brand-500" />
                Finding deliveries near you…
              </div>
            ) : jobs.length === 0 ? (
              <div className="map-delivery-card flex flex-col items-center gap-3 rounded-2xl bg-[#1c1d21] px-5 py-10 text-center">
                <span className="text-3xl" aria-hidden="true">🛵</span>
                <p className="text-sm font-semibold text-white">No live jobs in range</p>
                <p className="max-w-xs text-xs leading-relaxed text-gray-400">
                  Widen the radius or leave this screen open — new deliveries appear automatically.
                </p>
              </div>
            ) : (
              jobs.map((job) => (
                <DeliveryCard
                  key={job._id}
                  job={job}
                  onBid={setBidJob}
                  dark={darkTheme}
                  to={`/rider/jobs/${job._id}`}
                  actionLabel="View job"
                  compact
                />
              ))
            )}
          </div>

          <div className="border-t border-white/[0.08] px-4 py-2.5 text-[11px] leading-relaxed text-gray-400">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-semibold text-gray-200">
                {freeLeft > 0 ? `${freeLeft} free bids left` : `Bid fee ${money(fees?.bid ?? 0.05)}`}
              </span>
              <span>{Math.round((fees?.commissionRate ?? 0.12) * 100)}% commission on completion</span>
              {returnTrip?.enabled && (
                <span className="rounded-full bg-brand-500/15 px-2 py-0.5 font-semibold text-brand-200">
                  {returnTrip.activeDelivery
                    ? `Return trips · jobs near ${returnTrip.activeDelivery.area}`
                    : 'Return trips on'}
                </span>
              )}
            </div>
            <p className="mt-1 text-gray-500">
              Food jobs need an insulated box
              {user.hasInsulatedBox ? '' : ' (yours is off)'}.
            </p>
          </div>
        </div>
      </div>

      <BidModal
        job={bidJob}
        open={Boolean(bidJob)}
        onClose={() => setBidJob(null)}
        existingBid={bidJob?.myBid}
        onDone={() => {
          load();
        }}
      />
    </div>
  );
}
