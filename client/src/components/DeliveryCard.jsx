import { Link } from 'react-router-dom';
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
import { Badge } from './ui';

const toneClasses = {
  emerald: 'bg-brand-50 text-brand-700',
  indigo: 'bg-indigo-50 text-indigo-700',
  amber: 'bg-amber-50 text-amber-700',
  rose: 'bg-rose-50 text-rose-700',
  slate: 'bg-ink-100 text-ink-600',
};

function Chip({ children }) {
  return (
    <span className="rounded-full bg-ink-100 px-2.5 py-1 text-[11px] font-medium text-ink-600">
      {children}
    </span>
  );
}

function RouteRow({ tone, label, masked }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${
          tone === 'pickup' ? 'bg-brand-500 ring-brand-100' : 'bg-ink-900 ring-ink-100'
        }`}
      />
      <p className={`truncate text-sm ${masked ? 'italic text-ink-500' : 'text-ink-700'}`}>{label}</p>
    </div>
  );
}

export default function DeliveryCard({ job, onBid, compact = false, to, actionLabel = 'Details' }) {
  const pickup = job.pickup?.address || job.pickup?.area || 'Pickup';
  const dropoff = job.dropoff?.address || job.dropoff?.area || 'Dropoff';
  const canBid = job.status === 'bidding' && !job.myBid;
  const price = job.finalAmount ?? job.offeredAmount;

  return (
    <article className="group rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-900/[0.04] transition hover:shadow-float">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-400">
            {[job.parcelCategory ? CATEGORIES[job.parcelCategory] : null, job.weightKg ? `${job.weightKg} kg` : null]
              .filter(Boolean)
              .join(' · ') || 'Parcel'}
          </p>
          <h3 className="mt-1 truncate text-[15px] font-semibold leading-snug text-ink-900">{job.title}</h3>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge tone={statusTone[job.status]}>{statusLabel[job.status] || job.status}</Badge>
            {job.distanceKm ? <span className="text-[11px] text-ink-500">{km(job.distanceKm)}</span> : null}
          </div>
        </div>
        <div className="shrink-0 text-right">
          {price ? (
            <>
              <p className="text-xl font-extrabold tracking-tight text-ink-900">{money(price)}</p>
              <p className="text-[10px] uppercase tracking-wide text-ink-400">
                {job.finalAmount ? 'agreed' : 'budget'}
              </p>
            </>
          ) : (
            <p className="text-sm font-semibold text-ink-500">Open bids</p>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-2.5">
        <RouteRow tone="pickup" label={pickup} masked={!job.unlocked} />
        <div className="ml-[4px] h-4 border-l-2 border-dashed border-ink-200" />
        <RouteRow tone="dropoff" label={dropoff} masked={!job.unlocked} />
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {job.estimatedMinutes ? <Chip>~{duration(job.estimatedMinutes)}</Chip> : null}
        {job.isFragile ? <Chip>Fragile</Chip> : null}
        {job.requiresInsulatedBag ? <Chip>Insulated box</Chip> : null}
        {job.distanceFromRiderKm != null ? <Chip>{km(job.distanceFromRiderKm)} away</Chip> : null}
      </div>

      {!compact && (
        <div className="mt-3 flex items-center gap-3 text-[11px] text-ink-500">
          <span>{job.bidCount} {job.bidCount === 1 ? 'bid' : 'bids'}</span>
          {job.status === 'bidding' && (
            <span className="font-semibold text-brand-700">{timeLeft(job.biddingEndsAt)}</span>
          )}
          {job.createdAt && <span>· posted {relativeTime(job.createdAt)}</span>}
        </div>
      )}

      <div className="mt-4 flex items-center gap-2">
        <Link
          to={to || `/deliveries/${job._id}`}
          className="flex-1 rounded-2xl bg-ink-100 py-2.5 text-center text-sm font-semibold text-ink-900 transition hover:bg-ink-200 active:scale-[.98]"
        >
          {actionLabel}
        </Link>
        {job.myBid ? (
          <span
            className={`flex-1 rounded-2xl px-3 py-2.5 text-center text-xs font-semibold ${
              toneClasses[
                job.myBid.status === 'accepted' ? 'emerald' : job.myBid.status === 'pending' ? 'indigo' : 'slate'
              ]
            }`}
          >
            {money(job.myBid.amount)} · {bidStatusLabel[job.myBid.status]}
          </span>
        ) : (
          canBid &&
          onBid && (
            <button
              type="button"
              onClick={() => onBid(job)}
              className="flex-1 rounded-2xl bg-brand-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 active:scale-[.98]"
            >
              Place bid
            </button>
          )
        )}
      </div>
    </article>
  );
}
