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
} from '../lib/format';
import { Badge } from './ui';

const toneClasses = {
  emerald: 'bg-brand-50 text-brand-700',
  indigo: 'bg-indigo-50 text-indigo-700',
  amber: 'bg-amber-50 text-amber-700',
  rose: 'bg-rose-50 text-rose-700',
  slate: 'bg-ink-100 text-ink-600',
};

function Chip({ children, dark }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
      dark ? 'bg-white/[0.08] text-gray-300' : 'bg-ink-100 text-ink-600'
    }`}>
      {children}
    </span>
  );
}

function RouteRow({ tone, label, masked, dark }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${
          tone === 'pickup'
            ? dark
              ? 'bg-brand-500 ring-brand-500/20'
              : 'bg-brand-500 ring-brand-100'
            : dark
              ? 'bg-rose-400 ring-rose-500/20'
              : 'bg-ink-900 ring-ink-100'
        }`}
      />
      <p className={`truncate text-sm ${
        masked ? (dark ? 'italic text-gray-400' : 'italic text-ink-500') : dark ? 'text-gray-200' : 'text-ink-700'
      }`}>{label}</p>
    </div>
  );
}

export default function DeliveryCard({ job, onBid, compact = false, to, actionLabel = 'Details', dark = false }) {
  const pickup = job.pickup?.address || job.pickup?.area || 'Pickup';
  const dropoff = job.dropoff?.address || job.dropoff?.area || 'Dropoff';
  const canBid = job.status === 'bidding' && !job.myBid;
  const price = job.finalAmount ?? job.startingFare ?? job.offeredAmount;

  return (
    <article className={`group rounded-3xl p-4 shadow-card ring-1 transition hover:shadow-float ${
      dark ? 'bg-[#1c1d21] ring-white/[0.06]' : 'bg-white ring-ink-900/[0.04]'
    }`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`text-[10px] font-bold uppercase tracking-[0.14em] ${dark ? 'text-gray-400' : 'text-ink-400'}`}>
            {[job.parcelCategory ? CATEGORIES[job.parcelCategory] : null, job.weightKg ? `${job.weightKg} kg` : null]
              .filter(Boolean)
              .join(' · ') || 'Parcel'}
          </p>
          <h3 className={`mt-1 truncate text-[15px] font-semibold leading-snug ${dark ? 'text-white' : 'text-ink-900'}`}>{job.title}</h3>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge tone={statusTone[job.status]}>{statusLabel[job.status] || job.status}</Badge>
            {job.distanceKm ? <span className={`text-[11px] ${dark ? 'text-gray-400' : 'text-ink-500'}`}>{km(job.distanceKm)}</span> : null}
          </div>
        </div>
        <div className="shrink-0 text-right">
          {price ? (
            <>
              <p className={`text-xl font-extrabold tracking-tight ${dark ? 'text-white' : 'text-ink-900'}`}>{money(price)}</p>
              <p className={`text-[10px] uppercase tracking-wide ${dark ? 'text-gray-400' : 'text-ink-400'}`}>
                {job.finalAmount ? 'agreed' : 'starting fare'}
              </p>
            </>
          ) : (
            <p className={`text-sm font-semibold ${dark ? 'text-gray-400' : 'text-ink-500'}`}>Open bids</p>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-2.5">
        <RouteRow tone="pickup" label={pickup} masked={!job.unlocked} dark={dark} />
        <div className={`ml-[4px] h-4 border-l-2 border-dashed ${dark ? 'border-white/10' : 'border-ink-200'}`} />
        <RouteRow tone="dropoff" label={dropoff} masked={!job.unlocked} dark={dark} />
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {job.estimatedMinutes ? <Chip dark={dark}>~{duration(job.estimatedMinutes)}</Chip> : null}
        {job.isFragile ? <Chip dark={dark}>Fragile</Chip> : null}
        {job.requiresInsulatedBag ? <Chip dark={dark}>Insulated box</Chip> : null}
        {job.distanceFromRiderKm != null ? <Chip dark={dark}>{km(job.distanceFromRiderKm)} away</Chip> : null}
      </div>

      {!compact && (
        <div className={`mt-3 flex items-center gap-3 text-[11px] ${dark ? 'text-gray-400' : 'text-ink-500'}`}>
          <span>{job.bidCount} {job.bidCount === 1 ? 'bid' : 'bids'}</span>
          {job.createdAt && <span>· posted {relativeTime(job.createdAt)}</span>}
        </div>
      )}

      <div className="mt-4 flex items-center gap-2">
        <Link
          to={to || `/deliveries/${job._id}`}
          className={`flex-1 rounded-2xl py-2.5 text-center text-sm font-semibold transition active:scale-[.98] ${
            dark ? 'bg-white/[0.08] text-white hover:bg-white/[0.12]' : 'bg-ink-100 text-ink-900 hover:bg-ink-200'
          }`}
        >
          {actionLabel}
        </Link>
        {job.myBid ? (
          <div className="flex flex-1 items-center gap-2">
            <span
              className={`flex-1 rounded-2xl px-3 py-2.5 text-center text-xs font-semibold ${
                toneClasses[
                  job.myBid.status === 'accepted' ? 'emerald' : job.myBid.status === 'pending' ? 'indigo' : 'slate'
                ]
              }`}
            >
              {money(job.myBid.amount)} · {bidStatusLabel[job.myBid.status]}
            </span>
            {job.status === 'bidding' && job.myBid.status === 'pending' && onBid && (
              <button
                type="button"
                onClick={() => onBid(job)}
                className="rounded-2xl bg-brand-600 px-3 py-2.5 text-xs font-semibold text-white"
              >
                Update
              </button>
            )}
          </div>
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
