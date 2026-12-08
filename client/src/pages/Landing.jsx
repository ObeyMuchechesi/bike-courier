import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { money } from '../lib/format';

const steps = [
  {
    title: 'Post the delivery',
    body: 'Pin the pickup and dropoff, describe the parcel and set a budget. Posting is free.',
  },
  {
    title: 'Riders bid',
    body: 'Verified riders nearby send a price and a message. You see every bid in one list.',
  },
  {
    title: 'Pick and track',
    body: 'Accept the best bid, follow the live rider pin, then confirm handover with a 4-digit code.',
  },
];

export default function Landing() {
  const { user, fees } = useAuth();
  const bidFee = fees?.bid ?? 0.05;
  const unlockFee = fees?.unlock ?? 0.25;
  const freeBids = fees?.freeBids ?? 20;
  const commission = Math.round((fees?.commissionRate ?? 0.12) * 100);

  return (
    <div className="space-y-20">
      <section className="relative overflow-hidden rounded-3xl text-white">
        <img
          src="/photos/courier-hero.png"
          alt="Courier on a motorbike carrying a delivery backpack through Harare at sunset"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-slate-950/95 via-slate-950/80 to-slate-950/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-emerald-950/70 via-transparent to-transparent" />
        <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-emerald-500/30 blur-3xl" />

        <div className="relative max-w-2xl px-6 py-16 sm:px-12 sm:py-24">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-emerald-100 ring-1 ring-white/20">
            Bid-based bike delivery
          </span>
          <h1 className="mt-6 text-4xl font-extrabold leading-tight tracking-tight sm:text-6xl">
            Your parcel. Riders bid. You choose.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-emerald-50/90">
            BikeCourier turns every delivery into a small marketplace. Post it free, collect offers
            from riders near the pickup, and pay only the price you accept.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to={user ? '/dashboard' : '/register'}
              className="rounded-xl bg-white px-5 py-3 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50"
            >
              {user ? 'Go to dashboard' : 'Send a delivery'}
            </Link>
            <Link
              to={user?.role === 'rider' ? '/jobs' : '/register?role=rider'}
              className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-400"
            >
              Ride &amp; earn
            </Link>
          </div>

          <dl className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-white/15 pt-8">
            <div>
              <dt className="text-xs uppercase tracking-wide text-emerald-200">Posting</dt>
              <dd className="mt-1 text-lg font-semibold">Free</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-emerald-200">Bids</dt>
              <dd className="mt-1 text-lg font-semibold">First {freeBids} free</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-emerald-200">Address unlock</dt>
              <dd className="mt-1 text-lg font-semibold">{money(unlockFee)}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="grid gap-6 md:grid-cols-3">
        {steps.map((step, index) => (
          <div key={step.title} className="card p-6">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-sm font-bold text-emerald-700">
              0{index + 1}
            </span>
            <h3 className="mt-4 text-lg font-semibold text-slate-900">{step.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{step.body}</p>
          </div>
        ))}
      </section>

      <section className="grid items-center gap-8 lg:grid-cols-2">
        <figure className="relative overflow-hidden rounded-3xl ring-1 ring-slate-900/10">
          <img
            src="/photos/courier-handoff.png"
            alt="Courier handing a parcel to a customer at their gate"
            className="h-[380px] w-full object-cover"
          />
          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 to-transparent p-6 text-white">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-200">Last mile</p>
            <p className="mt-1 text-lg font-semibold">Local riders who know every shortcut</p>
          </figcaption>
        </figure>

        <div className="space-y-4">
          <h2 className="text-3xl font-bold tracking-tight text-slate-900">
            A wallet built for riders, not subscriptions
          </h2>
          <p className="text-slate-600">
            Riders top up once and spend credit only when they act: a small fee to reveal an exact
            address, and a small fee to place a bid. No bid means no charge. Clients never pay to post.
          </p>
          <div className="card divide-y divide-slate-100">
            <div className="flex items-center justify-between p-4">
              <span className="text-sm text-slate-600">Post a delivery</span>
              <span className="text-sm font-semibold text-emerald-700">Free</span>
            </div>
            <div className="flex items-center justify-between p-4">
              <span className="text-sm text-slate-600">Reveal full pickup &amp; dropoff</span>
              <span className="text-sm font-semibold text-slate-900">{money(unlockFee)}</span>
            </div>
            <div className="flex items-center justify-between p-4">
              <span className="text-sm text-slate-600">Place a bid</span>
              <span className="text-sm font-semibold text-slate-900">
                Free for your first {freeBids}, then {money(bidFee)}
              </span>
            </div>
            <div className="flex items-center justify-between p-4">
              <span className="text-sm text-slate-600">Delivery price</span>
              <span className="text-sm font-semibold text-slate-900">Agreed with the client</span>
            </div>
            <div className="flex items-center justify-between p-4">
              <span className="text-sm text-slate-600">Platform commission</span>
              <span className="text-sm font-semibold text-slate-900">{commission}% on completion</span>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            New riders get a welcome credit so the first bids are on us. Top up with EcoCash,
            OneMoney or card through PayNow.
          </p>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="card p-8">
          <span className="pill bg-emerald-50 text-emerald-700">For senders</span>
          <h3 className="mt-4 text-2xl font-bold text-slate-900">Move anything, pay a fair price</h3>
          <ul className="mt-4 space-y-2 text-sm text-slate-600">
            <li>• Post documents, food, parcels or spare parts in under a minute.</li>
            <li>• Compare rider prices and ratings side by side.</li>
            <li>• Accept the bid you like, then call your rider directly.</li>
          </ul>
          <Link to="/register" className="btn-primary mt-6">
            Create a sender account
          </Link>
        </div>

        <div className="card p-8">
          <span className="pill bg-amber-50 text-amber-700">For riders</span>
          <h3 className="mt-4 text-2xl font-bold text-slate-900">Bid only on jobs you want</h3>
          <ul className="mt-4 space-y-2 text-sm text-slate-600">
            <li>• See live jobs around your current location.</li>
            <li>• Spend a small unlock fee to see exact addresses once.</li>
            <li>• Place a bid with your price and message — no calls first.</li>
          </ul>
          <Link to="/register?role=rider" className="btn-dark mt-6">
            Start riding
          </Link>
        </div>
      </section>
    </div>
  );
}
