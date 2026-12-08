import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import BidModal from '../components/BidModal';
import ClientMapHome from '../components/ClientMapHome';
import DeliveryCard from '../components/DeliveryCard';
import ReturnTripToggle from '../components/ReturnTripToggle';
import RiderCapability from '../components/RiderCapability';
import WalletCard from '../components/WalletCard';
import { Badge, EmptyState, Loader, Notice, PageHeader, StatCard } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { bidStatusLabel, date, money, statusLabel, statusTone } from '../lib/format';

function RiderWalletCard() {
  return <WalletCard className="h-full" />;
}

function AvailabilityCard() {
  const { user, updateProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState('');

  const toggle = async (event) => {
    setBusy(true);
    setMessage('');
    try {
      await updateProfile({ isAvailable: event.target.checked });
    } catch (err) {
      setMessage(errorMessage(err, 'Could not update availability.'));
    } finally {
      setBusy(false);
    }
  };

  const shareLocation = () => {
    if (!navigator.geolocation) {
      setMessage('This browser cannot share a location.');
      return;
    }
    setLocating(true);
    setMessage('');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          await updateProfile({
            location: { lat: position.coords.latitude, lng: position.coords.longitude },
          });
          setMessage('Location saved — the job feed is now sorted by distance.');
        } catch (err) {
          setMessage(errorMessage(err, 'Could not save your location.'));
        } finally {
          setLocating(false);
        }
      },
      () => {
        setMessage('Location permission was declined.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-900">Available for jobs</p>
          <p className="text-xs text-slate-500">
            {user.isAvailable ? 'Clients can see you are online.' : 'Turn on when you are ready to ride.'}
          </p>
        </div>
        <label className="relative inline-flex cursor-pointer items-center">
          <input type="checkbox" checked={user.isAvailable} onChange={toggle} disabled={busy} className="peer sr-only" />
          <span className="h-7 w-12 rounded-full bg-slate-300 transition peer-checked:bg-emerald-600" />
          <span className="absolute left-1 h-5 w-5 rounded-full bg-white transition peer-checked:translate-x-5" />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={shareLocation} disabled={locating} className="btn-ghost">
          {locating ? 'Finding you…' : user.location ? 'Update my location' : 'Share my location'}
        </button>
        {user.location ? (
          <span className="text-xs text-slate-500">
            Pin saved {Number(user.location.lat).toFixed(3)}, {Number(user.location.lng).toFixed(3)}
          </span>
        ) : (
          <span className="text-xs text-slate-500">No pin yet — the feed shows every live job.</span>
        )}
      </div>
      {message && <p className="mt-3 text-xs text-emerald-700">{message}</p>}
    </div>
  );
}

export default function Dashboard() {
  const { user, fees } = useAuth();
  const [deliveries, setDeliveries] = useState([]);
  const [nearby, setNearby] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [bidJob, setBidJob] = useState(null);
  const requestInFlight = useRef(false);

  const locationKey = user?.location
    ? `${user.location.lat},${user.location.lng}:${user.lastLocationUpdate || ''}`
    : 'none';

  const load = useCallback(async () => {
    if (requestInFlight.current) return;
    if (user.role === 'rider' && user.riderVerification?.status !== 'verified') {
      setLoading(false);
      return;
    }
    requestInFlight.current = true;
    try {
      setError('');
      if (user.role === 'admin') {
        const { data } = await api.get('/admin/stats');
        setStats(data);
      } else {
        const { data } = await api.get('/deliveries');
        setDeliveries(data.deliveries || []);
        if (user.role === 'rider') {
          const locationAge = user.lastLocationUpdate
            ? Date.now() - new Date(user.lastLocationUpdate).getTime()
            : Infinity;
          const params = user.location && locationAge < 15 * 60 * 1000
            ? { lat: user.location.lat, lng: user.location.lng }
            : {};
          const { data: feed } = await api.get('/deliveries/nearby', { params });
          setNearby((feed.deliveries || []).slice(0, 3));
        }
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not load your dashboard.'));
    } finally {
      setLoading(false);
      requestInFlight.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.role, locationKey, user.riderVerification?.status]);

  useEffect(() => {
    if (user.role === 'rider' && user.riderVerification?.status !== 'verified') return undefined;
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
  }, [load, user.role, user.riderVerification?.status]);

  if (loading) return <Loader label="Loading your dashboard…" />;

  const bidFee = money(fees?.bid ?? 0.05);

  if (user.role === 'admin') {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Admin"
          title="Marketplace overview"
          description="Live counts across the whole platform."
          action={
            <Link to="/admin" className="btn-primary">
              Open console
            </Link>
          }
        />
        {stats && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Open jobs" value={stats.openJobs} hint="Still taking bids" tone="emerald" />
            <StatCard label="Clients" value={stats.clients} />
            <StatCard label="Riders" value={stats.riders} />
            <StatCard label="Bids placed" value={stats.bids} />
            <StatCard label="Fee revenue" value={money(stats.feeRevenue)} hint="Bid + unlock fees" />
            <StatCard label="Wallet float" value={money(stats.walletFloat)} hint="Rider balances held" />
          </div>
        )}
      </div>
    );
  }

  if (user.role === 'client') {
    return <ClientMapHome deliveries={deliveries} error={error} user={user} />;
  }

  if (user.role === 'rider' && user.riderVerification?.status !== 'verified') {
    const submitted = ['pending', 'rejected'].includes(user.riderVerification?.status);
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <PageHeader
          eyebrow={`Hello, ${user.name.split(' ')[0]}`}
          title={submitted ? 'Rider verification in progress' : 'Verify your rider account'}
          description={
            submitted
              ? 'Your job feed will unlock once an admin has reviewed your details.'
              : 'Submit your ID number, bike registration and rider photo to start receiving jobs.'
          }
        />
        <Notice tone={user.riderVerification?.status === 'rejected' ? 'warning' : 'info'}>
          {user.riderVerification?.status === 'rejected'
            ? `Your application was not approved. ${user.riderVerification.rejectionReason || 'Please review your details and resubmit.'}`
            : submitted
              ? 'Waiting for verification. You cannot browse or bid on jobs yet.'
              : 'Verification is required before you can browse or bid on jobs.'}
        </Notice>
        <Link to="/rider/verification" className="btn-primary inline-flex">
          {user.riderVerification?.status === 'pending' ? 'View verification status' : 'Complete rider verification'}
        </Link>
      </div>
    );
  }

  const activeJobs = deliveries.filter((job) => ['assigned', 'picked_up', 'in_transit'].includes(job.status));
  const myBids = deliveries.filter((job) => job.myBid);
  const wins = myBids.filter((job) => job.myBid.status === 'accepted');

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`Hello, ${user.name.split(' ')[0]}`}
        title="Rider dashboard"
        description={
          (user.totalBids || 0) < (fees?.freeBids ?? 20)
            ? `Your first ${fees?.freeBids ?? 20} bids are free — after that each bid costs ${bidFee}.`
            : `Each bid costs ${bidFee} from your wallet. A ${Math.round((fees?.commissionRate ?? 0.12) * 100)}% commission applies on completion.`
        }
        action={
          <Link to="/jobs" className="btn-primary">
            Browse live jobs
          </Link>
        }
      />

      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-4 lg:grid-cols-3">
        <RiderWalletCard />
        <div className="space-y-4 lg:col-span-2">
          <AvailabilityCard />
          <ReturnTripToggle />
          <RiderCapability />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Active deliveries" value={activeJobs.length} tone="emerald" />
        <StatCard label="Bids placed" value={myBids.length} />
        <StatCard label="Bids accepted" value={wins.length} />
      </div>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Jobs near you</h2>
          <Link to="/jobs" className="text-sm font-semibold text-emerald-700 hover:underline">
            See all
          </Link>
        </div>
        {nearby.length === 0 ? (
          <EmptyState
            icon="🛵"
            title="No live jobs right now"
            description="New deliveries appear here as soon as clients post them."
            action={
              <Link to="/jobs" className="btn-ghost">
                Refresh job feed
              </Link>
            }
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {nearby.map((job) => (
              <DeliveryCard key={job._id} job={job} onBid={setBidJob} />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">Your active deliveries</h2>
        {activeJobs.length === 0 ? (
          <div className="card p-6 text-sm text-slate-600">
            Win a bid and the delivery will show up here with start and complete buttons.
          </div>
        ) : (
          <div className="card divide-y divide-slate-100">
            {activeJobs.map((job) => (
              <Link key={job._id} to={`/deliveries/${job._id}`} className="flex items-center justify-between gap-4 p-4 hover:bg-slate-50">
                <div>
                  <p className="font-semibold text-slate-900">{job.title}</p>
                  <p className="text-xs text-slate-500">
                    {job.pickup.address || job.pickup.area} → {job.dropoff.address || job.dropoff.area}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge tone={statusTone[job.status]}>{statusLabel[job.status]}</Badge>
                  {job.myBid && <span className="text-sm font-semibold text-slate-900">{money(job.myBid.amount)}</span>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">Your bids</h2>
        {myBids.length === 0 ? (
          <div className="card p-6 text-sm text-slate-600">
            You have not bid on anything yet. Open the job feed to place your first bid.
          </div>
        ) : (
          <div className="card overflow-hidden">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-head px-4 py-3">Delivery</th>
                  <th className="table-head px-4 py-3">Bid</th>
                  <th className="table-head px-4 py-3">Status</th>
                  <th className="table-head px-4 py-3">Posted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {myBids.map((job) => (
                  <tr key={job._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/deliveries/${job._id}`} className="font-medium text-slate-900 hover:underline">
                        {job.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{money(job.myBid.amount)}</td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          job.myBid.status === 'accepted'
                            ? 'emerald'
                            : job.myBid.status === 'pending'
                              ? 'indigo'
                              : 'slate'
                        }
                      >
                        {bidStatusLabel[job.myBid.status]}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{date(job.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <BidModal
        job={bidJob}
        open={Boolean(bidJob)}
        onClose={() => setBidJob(null)}
        existingBid={bidJob?.myBid}
        onDone={() => load()}
      />
    </div>
  );
}
