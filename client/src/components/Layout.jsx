import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { initials, money } from '../lib/format';

const navFor = (role) => {
  if (role === 'client') {
    return [
      { to: '/dashboard', label: 'Dashboard' },
      { to: '/deliveries/new', label: 'Post a delivery' },
    ];
  }
  if (role === 'rider') {
    return [
      { to: '/dashboard', label: 'Dashboard' },
      { to: '/jobs', label: 'Job feed' },
      { to: '/wallet', label: 'Wallet' },
    ];
  }
  if (role === 'admin') {
    return [
      { to: '/dashboard', label: 'Dashboard' },
      { to: '/admin', label: 'Console' },
    ];
  }
  return [];
};

export default function Layout() {
  const { user, wallet, logout } = useAuth();
  const navigate = useNavigate();
  const links = navFor(user?.role);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to={user ? '/dashboard' : '/'} className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600">
              <svg viewBox="0 0 64 64" className="h-6 w-6" aria-hidden="true">
                <circle cx="18" cy="46" r="8" fill="none" stroke="#fff" strokeWidth="5" />
                <circle cx="46" cy="46" r="8" fill="none" stroke="#fff" strokeWidth="5" />
                <path d="M30 42h8l3-10H28" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" />
                <rect x="30" y="14" width="13" height="15" rx="3" fill="#fff" />
              </svg>
            </span>
            <span className="text-lg font-extrabold tracking-tight text-slate-900">
              Bike<span className="text-emerald-600">Courier</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-slate-100 text-slate-900'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            {user && user.role === 'rider' && (
              <Link
                to="/wallet"
                className="hidden rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100 sm:inline"
                title="Wallet balance"
              >
                {money(wallet.balance, wallet.currency)}
              </Link>
            )}
            {user ? (
              <>
                <div className="flex items-center gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">
                    {initials(user.name)}
                  </span>
                  <div className="hidden leading-tight sm:block">
                    <p className="text-sm font-semibold text-slate-900">{user.name}</p>
                    <p className="text-xs capitalize text-slate-500">{user.role}</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    logout();
                    navigate('/login');
                  }}
                  className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900">
                  Sign in
                </Link>
                <Link to="/register" className="btn-primary">
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>

        {links.length > 0 && (
          <nav className="flex gap-1 overflow-x-auto border-t border-slate-200 px-4 py-2 md:hidden">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  `whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${
                    isActive ? 'bg-slate-100 text-slate-900' : 'text-slate-600'
                  }`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Outlet />
      </main>

      <footer className="mt-12 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>© {new Date().getFullYear()} BikeCourier. Deliveries, decided by bids.</p>
          <p>Bikes only, 10 kg max · Riders pay for unlocks, first bids are free · Clients post free.</p>
        </div>
      </footer>
    </div>
  );
}
