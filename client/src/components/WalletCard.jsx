import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { money } from '../lib/format';

/** The dark "card" look riders expect from a wallet screen. */
export default function WalletCard({ children, showTopUp = true, className = '' }) {
  const { wallet, fees } = useAuth();
  const pct = Math.round((fees?.commissionRate ?? 0.12) * 100);

  return (
    <div
      className={`relative overflow-hidden rounded-4xl bg-gradient-to-br from-ink-900 via-ink-900 to-brand-900 p-6 text-white shadow-float ${className}`}
    >
      <div className="pointer-events-none absolute -right-12 -top-14 h-40 w-40 rounded-full bg-brand-500/25 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-16 -left-10 h-36 w-36 rounded-full bg-brand-500/10 blur-2xl" />

      <div className="relative">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-200">Wallet balance</p>
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-white/80">
            {wallet.currency || 'USD'}
          </span>
        </div>
        <p className="mt-2 text-4xl font-extrabold tracking-tight">{money(wallet.balance, wallet.currency)}</p>
        <p className="mt-1.5 text-xs leading-relaxed text-brand-100/80">
          Bid {money(fees?.bid ?? 0.05)} · Unlock {money(fees?.unlock ?? 0.25)} · {pct}% commission per completed
          delivery
        </p>

        {children}

        {showTopUp && (
          <Link
            to="/wallet"
            className="mt-4 inline-flex rounded-2xl bg-brand-500 px-4 py-2.5 text-sm font-bold text-ink-900 transition hover:bg-brand-400 active:scale-[.98]"
          >
            Top up wallet
          </Link>
        )}
      </div>
    </div>
  );
}
