import { Link } from 'react-router-dom';
import { Badge } from './ui';
import {
  bidStatusLabel,
  CATEGORIES,
  duration,
  km,
  money,
  relativeTime,
  statusLabel,
  statusTone,
  timeLeft,
} from '../lib/format';

export default function DeliveryCard({ job, onBid, compact = false }) {
  const pickup = job.pickup?.address || job.pickup?.area || 'Pickup';
  const dropoff = job.dropoff?.address || job.dropoff?.area || 'Dropoff';
  const canBid = job.status === 'bidding' && !job.myBid;

  return (
    <div className="card flex flex-col gap-4 p-5 transition hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-semibold text-slate-900">{job.title}</h3>
            <Badge tone={statusTone[job.status]}>{statusLabel[job.status] || job.status}</Badge>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {[
              job.parcelCategory ? CATEGORIES[job.parcelCategory] : null,
              job.weightKg ? `${job.weightKg} kg` : null,
              job.distanceKm ? km(job.distanceKm) : null,
              job.estimatedMinutes ? `~${duration(job.estimatedMinutes)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {(job.isFragile || job.requiresInsulatedBag) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {job.isFragile && <span className="pill bg-amber-50 text-amber-700">Fragile</span>}
              {job.requiresInsulatedBag && (
                <span className="pill bg-sky-50 text-sky-700">Insulated box</span>
              )}
            </div>
          )}
        </div>
        <div className="text-right">
          {job.finalAmount ? (
            <>
              <p className="text-xs uppercase tracking-wide text-slate-400">Agreed</p>
              <p className="text-lg font-bold text-slate-900">{money(job.finalAmount)}</p>
            </>
          ) : job.offeredAmount ? (
            <>
              <p className="text-xs uppercase tracking-wide text-slate-400">Budget</p>
              <p className="text-lg font-bold text-slate-900">{money(job.offeredAmount)}</p>
            </>
          ) : (
            <p className="text-sm font-semibold text-slate-500">Open bids</p>
          )}
        </div>
      </div>

      <div className="space-y-1.5 text-sm">
        <p className="flex gap-2 text-slate-600">
          <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
          <span className={job.unlocked ? '' : 'italic text-slate-500'}>{pickup}</span>
        </p>
        <p className="flex gap-2 text-slate-600">
          <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-slate-900" />
          <span className={job.unlocked ? '' : 'italic text-slate-500'}>{dropoff}</span>
        </p>
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          <span>{job.bidCount} {job.bidCount === 1 ? 'bid' : 'bids'}</span>
          {job.status === 'bidding' && <span className="font-medium text-emerald-700">{timeLeft(job.biddingEndsAt)}</span>}
          {job.distanceFromRiderKm != null && <span>{km(job.distanceFromRiderKm)} from you</span>}
          {job.createdAt && <span>Posted {relativeTime(job.createdAt)}</span>}
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2">
        <Link to={`/deliveries/${job._id}`} className="btn-ghost flex-1 sm:flex-none">
          View details
        </Link>
        {job.myBid ? (
          <Badge tone={job.myBid.status === 'accepted' ? 'emerald' : job.myBid.status === 'pending' ? 'indigo' : 'slate'}>
            Your bid {money(job.myBid.amount)} · {bidStatusLabel[job.myBid.status]}
          </Badge>
        ) : (
          canBid &&
          onBid && (
            <button type="button" onClick={() => onBid(job)} className="btn-primary flex-1 sm:flex-none">
              Place a bid
            </button>
          )
        )}
      </div>
    </div>
  );
}
