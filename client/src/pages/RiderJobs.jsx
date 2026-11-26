import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import BidModal from '../components/BidModal';
import DeliveryCard from '../components/DeliveryCard';
import { EmptyState, Loader, Notice, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { money, VEHICLES } from '../lib/format';

const RADIUS_OPTIONS = [3, 5, 8, 12, 20];

export default function RiderJobs() {
  const { user, wallet, fees, updateProfile } = useAuth();
  const [jobs, setJobs] = useState([]);
  const [radius, setRadius] = useState(fees?.defaultRadiusKm || 8);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [bidJob, setBidJob] = useState(null);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState('');

  const locKey = user?.location ? `${user.location.lat},${user.location.lng}` : 'none';

  const load = useCallback(async () => {
    try {
      setError('');
      const params = { radiusKm: radius };
      if (user.location) {
        params.lat = user.location.lat;
        params.lng = user.location.lng;
      }
      const { data } = await api.get('/deliveries/nearby', { params });
      setJobs(data.deliveries || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load live jobs.'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radius, locKey]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 12000);
    return () => clearInterval(timer);
  }, [load]);

  const shareLocation = () => {
    if (!navigator.geolocation) {
      setNotice('This browser cannot share a location.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          await updateProfile({
            location: { lat: position.coords.latitude, lng: position.coords.longitude },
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

  const toggleAvailable = async (event) => {
    try {
      await updateProfile({ isAvailable: event.target.checked });
    } catch (err) {
      setNotice(errorMessage(err, 'Could not update availability.'));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Job feed"
        title="Live deliveries"
        description="Refresh happens automatically every few seconds. Unlock an address only when you are ready to bid."
        action={
          <Link to="/wallet" className="btn-ghost">
            Wallet {money(wallet.balance, wallet.currency)}
          </Link>
        }
      />

      <div className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor="radius">
              Radius
            </label>
            <select
              id="radius"
              value={radius}
              onChange={(event) => setRadius(Number(event.target.value))}
              className="input py-2"
            >
              {RADIUS_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option} km
                </option>
              ))}
            </select>
          </div>
          <button type="button" onClick={shareLocation} disabled={locating} className="btn-ghost self-end">
            {locating ? 'Finding you…' : user.location ? 'Update location' : 'Share location'}
          </button>
        </div>

        <label className="flex cursor-pointer items-center gap-3 text-sm font-medium text-slate-700">
          <span>{user.isAvailable ? 'Available' : 'Offline'}</span>
          <span className="relative inline-flex items-center">
            <input type="checkbox" checked={user.isAvailable} onChange={toggleAvailable} className="peer sr-only" />
            <span className="h-7 w-12 rounded-full bg-slate-300 transition peer-checked:bg-emerald-600" />
            <span className="absolute left-1 h-5 w-5 rounded-full bg-white transition peer-checked:translate-x-5" />
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className="pill bg-slate-100 text-slate-700">
          {VEHICLES[user.vehicleType] || 'Motorbike'} · up to {user.carrierCapacityKg ?? 5} kg
        </span>
        {user.hasInsulatedBox ? (
          <span className="pill bg-emerald-50 text-emerald-700">Insulated box</span>
        ) : (
          <span className="pill bg-amber-50 text-amber-700">No insulated box — food jobs are hidden</span>
        )}
        <span className="text-slate-500">Change this in your dashboard.</span>
      </div>

      {notice && <Notice tone="info">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!user.location && (
        <Notice tone="warning">
          Share your location to see jobs within {radius} km and sort them by distance.
        </Notice>
      )}

      {loading ? (
        <Loader label="Finding deliveries near you…" />
      ) : jobs.length === 0 ? (
        <EmptyState
          icon="🛵"
          title="No live jobs in range"
          description="Try a wider radius, or leave this page open — new deliveries appear here automatically."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {jobs.map((job) => (
            <DeliveryCard key={job._id} job={job} onBid={setBidJob} />
          ))}
        </div>
      )}

      <BidModal
        job={bidJob}
        open={Boolean(bidJob)}
        onClose={() => setBidJob(null)}
        onDone={(bid) => {
          setJobs((current) =>
            current.map((job) =>
              job._id === bidJob?._id
                ? { ...job, bidCount: job.bidCount + 1, myBid: { _id: bid._id, amount: bid.amount, status: 'pending' } }
                : job
            )
          );
          load();
        }}
      />

      <p className="text-center text-xs text-slate-500">
        {(user.totalBids || 0) < (fees?.freeBids ?? 20)
          ? `Free onboarding bids left: ${Math.max(0, (fees?.freeBids ?? 20) - (user.totalBids || 0))} · then ${money(fees?.bid ?? 0.5)} per bid`
          : `Bid fee ${money(fees?.bid ?? 0.5)}`}{' '}
        · Address unlock {money(fees?.unlock ?? 0.25)} · {Math.round((fees?.commissionRate ?? 0.12) * 100)}% commission on completion
      </p>
    </div>
  );
}
