import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import BottomNav from './BottomNav';
import NotificationCenter from './NotificationCenter';
import { useAuth } from '../context/AuthContext';
import { homeFor, initials, money } from '../lib/format';
import useSystemTheme from '../lib/useSystemTheme';

const navFor = (role) => {
  if (role === 'client') {
    return [
      { to: '/client', label: 'Dashboard' },
      { to: '/deliveries/new', label: 'Post a delivery' },
    ];
  }
  if (role === 'rider') {
    return [
      { to: '/rider', label: 'Dashboard' },
      { to: '/jobs', label: 'Job feed' },
      { to: '/earnings', label: 'Earnings' },
      { to: '/wallet', label: 'Wallet' },
    ];
  }
  if (role === 'admin') {
    return [
      { to: '/admin', label: 'Console' },
    ];
  }
  if (role === 'fleet_owner') {
    return [{ to: '/fleet', label: 'Fleet dashboard' }];
  }
  if (role === 'superadmin') {
    return [
      { to: '/superadmin', label: 'Overview' },
      { to: '/admin', label: 'Operations console' },
    ];
  }
  return [];
};

export default function Layout() {
  const { user, wallet, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const darkMap = useSystemTheme();
  const links = navFor(user?.role);
  const immersiveClientMap =
    user?.role === 'client' && ['/client', '/dashboard'].includes(location.pathname);
  const immersiveRiderJobs = user?.role === 'rider' && location.pathname === '/jobs';
  const riderJobsPath = location.pathname === '/jobs';
  const hideHeader = immersiveClientMap || riderJobsPath;
  const fullBleed = riderJobsPath || immersiveClientMap;
  return (
    <div className={`${fullBleed ? 'flex h-[100dvh] flex-col overflow-hidden' : 'min-h-screen'} bg-ink-100`}>
      <header
        className={`${hideHeader ? 'hidden' : ''} sticky top-0 z-40 shrink-0 border-b pt-[env(safe-area-inset-top)] backdrop-blur-xl ${
          darkMap ? 'border-white/10 bg-[#121316]/95' : 'border-ink-200/70 bg-white/85'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link to={user ? homeFor(user.role) : '/'} className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-teal-600 shadow-sm">
              <svg viewBox="0 0 64 64" className="h-6 w-6" aria-hidden="true">
                <circle cx="18" cy="46" r="8" fill="none" stroke="#fff" strokeWidth="5" />
                <circle cx="46" cy="46" r="8" fill="none" stroke="#fff" strokeWidth="5" />
                <path d="M30 42h8l3-10H28" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" />
                <rect x="30" y="14" width="13" height="15" rx="3" fill="#fff" />
              </svg>
            </span>
            <span className={`text-lg font-extrabold tracking-tight ${darkMap ? 'text-white' : 'text-ink-900'}`}>
              Bike<span className="text-brand-600">Courier</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  `rounded-xl px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? darkMap
                        ? 'bg-white/10 text-white'
                        : 'bg-ink-100 text-ink-900'
                      : darkMap
                        ? 'text-gray-300 hover:bg-white/10 hover:text-white'
                        : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900'
                  }`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            {!immersiveClientMap && <NotificationCenter />}
            {user?.role === 'rider' && (
              <span
                className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold sm:inline-flex ${
                  user.isAvailable
                    ? darkMap
                      ? 'bg-brand-500/15 text-brand-200'
                      : 'bg-brand-50 text-brand-700'
                    : darkMap
                      ? 'bg-white/10 text-gray-300'
                      : 'bg-ink-100 text-ink-500'
                }`}
                title={user.isAvailable ? 'Available for jobs' : 'Offline'}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    user.isAvailable ? 'bg-brand-500' : 'bg-ink-400'
                  }`}
                />
                {user.isAvailable ? 'Online' : 'Offline'}
              </span>
            )}
            {user && user.role === 'rider' && (
              <Link
                to="/wallet"
                className="rounded-full bg-ink-900 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-ink-700"
                title="Wallet balance"
              >
                {money(wallet.balance, wallet.currency)}
              </Link>
            )}
            {user ? (
              <>
                <Link to={homeFor(user.role)} className="flex items-center gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                    {initials(user.name)}
                  </span>
                  <div className="hidden leading-tight lg:block">
                    <p className={`text-sm font-semibold ${darkMap ? 'text-white' : 'text-ink-900'}`}>{user.name}</p>
                    <p className={`text-xs capitalize ${darkMap ? 'text-gray-400' : 'text-ink-500'}`}>{user.role}</p>
                  </div>
                </Link>
                <button
                  onClick={() => {
                    logout();
                    navigate('/login');
                  }}
                  className={`hidden rounded-xl px-2.5 py-1.5 text-sm font-medium transition md:inline-flex ${
                    darkMap ? 'text-gray-300 hover:bg-white/10 hover:text-white' : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900'
                  }`}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="rounded-xl px-3 py-2 text-sm font-medium text-ink-600 hover:text-ink-900">
                  Sign in
                </Link>
                <Link to="/register" className="btn-primary">
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {immersiveClientMap && (
        <div className="pointer-events-none absolute right-4 top-[calc(env(safe-area-inset-top)_+_1rem)] z-[60] rounded-xl bg-[#1c1c1e] shadow-xl [&>*]:pointer-events-auto">
          <NotificationCenter />
        </div>
      )}

      {fullBleed ? (
        <main className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </main>
      ) : (
        <main className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:px-6 md:pb-12 lg:px-8">
          <Outlet />
        </main>
      )}

      {!immersiveClientMap && (
        <BottomNav forceVisible={immersiveRiderJobs} forceDark={immersiveRiderJobs} />
      )}
    </div>
  );
}
