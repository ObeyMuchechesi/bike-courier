import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { homeFor } from '../lib/format';
import useSystemTheme from '../lib/useSystemTheme';

const Icon = ({ path, filled }) => (
  <svg
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-5 w-5"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
);

const ICONS = {
  home: 'M3 10.5 12 3l9 7.5M5 9.5V21h5v-6h4v6h5V9.5',
  post: 'M12 5v14M5 12h14',
  jobs: 'M3 7h18M6 7V5h12v2M5 7v12h14V7M9 11h6',
  wallet: 'M3 7h15a3 3 0 0 1 3 3v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 0V6a2 2 0 0 1 2-2h11M16 13h2',
  earnings: 'M4 20V10m5 10V4m5 16v-7m5 7V7',
  console: 'M4 5h16v14H4zM8 9l3 3-3 3M13 15h4',
  fleet: 'M3 16h18l-2-7H5l-2 7Zm3 0v3m12-3v3M7 9l1-4h8l1 4M7 19h2m6 0h2',
};

const tabsFor = (role) => {
  if (role === 'rider') {
    return [
      { to: '/rider', label: 'Home', icon: 'home' },
      { to: '/jobs', label: 'Jobs', icon: 'jobs' },
      { to: '/earnings', label: 'Earnings', icon: 'earnings' },
      { to: '/wallet', label: 'Wallet', icon: 'wallet' },
    ];
  }
  if (role === 'client') {
    return [
      { to: '/client', label: 'Home', icon: 'home' },
      { to: '/deliveries/new', label: 'Post', icon: 'post' },
    ];
  }
  if (role === 'fleet_owner') return [{ to: '/fleet', label: 'Fleet', icon: 'fleet' }];
  if (role === 'superadmin') return [{ to: '/superadmin', label: 'Overview', icon: 'console' }];
  return [{ to: '/admin', label: 'Console', icon: 'console' }];
};

export default function BottomNav({ forceVisible = false, forceDark = false }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const darkMap = useSystemTheme() || forceDark;
  if (!user) return null;

  return (
    <nav
      aria-label="Primary navigation"
      className={`fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur ${
        forceVisible ? '' : 'md:hidden'
      } ${
        darkMap ? 'border-white/10 bg-[#121316]/95' : 'border-ink-200 bg-white/95'
      }`}
    >
      <div className="flex items-stretch">
        {tabsFor(user.role).map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition ${
                isActive
                  ? darkMap
                    ? 'text-brand-200'
                    : 'text-brand-700'
                  : darkMap
                    ? 'text-gray-400'
                    : 'text-ink-500'
              }`
            }
          >
            <Icon path={ICONS[tab.icon]} />
            {tab.label}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => {
            logout();
            navigate('/login');
          }}
          className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold ${
            darkMap ? 'text-gray-400' : 'text-ink-500'
          }`}
        >
          <Icon path="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h9" />
          Sign out
        </button>
      </div>
    </nav>
  );
}
