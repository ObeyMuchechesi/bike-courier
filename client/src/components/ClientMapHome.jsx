import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { CATEGORY_OPTIONS, statusLabel } from '../lib/format';
import { Notice } from './ui';

const MapCanvas = lazy(() => import('./MapCanvas'));

const HARARE_CENTER = [-17.8292, 31.0522];

const CATEGORY_ICONS = {
  food: '🍔',
  medicine: '💊',
  small_parcel: '📦',
};

const HOME_SHORTCUTS = [
  {
    id: 'bike',
    label: 'Bike',
    category: null,
    description: 'Documents and parcels, carried by a local motorbike courier.',
  },
  {
    id: 'food',
    label: 'Food',
    category: 'food',
    description: 'Meals carried carefully by motorbike.',
  },
  {
    id: 'medicine',
    label: 'Medicine',
    category: 'medicine',
    description: 'A quick, careful motorbike trip for medicine.',
  },
  {
    id: 'small_parcel',
    label: 'Parcel',
    category: 'small_parcel',
    description: 'Send a small parcel with a nearby motorbike rider.',
  },
];

const locationErrorMessage = (code) => {
  if (code === 1) return 'Location permission denied. Allow location access to center the map on you.';
  if (code === 2) return 'Your location is unavailable. Showing the saved or default map area.';
  return 'Location request timed out. Showing the saved or default map area.';
};

export default function ClientMapHome({ deliveries, error, user }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [selectedPin, setSelectedPin] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('bike');
  const [livePosition, setLivePosition] = useState(null);
  const [locationError, setLocationError] = useState('');
  const [followLocation, setFollowLocation] = useState(true);
  const pickupAddress = livePosition
    ? 'Your current location'
    : user.location?.address ||
      user.location?.area ||
      (locationError ? 'Choose a pickup point' : 'Detecting your location…');
  const areaLabel = livePosition
    ? 'Current location'
    : user.location?.area || (locationError ? 'Harare, ZW' : 'Locating…');
  const savedCenter =
    user.location &&
    Number.isFinite(Number(user.location.lat)) &&
    Number.isFinite(Number(user.location.lng))
      ? [Number(user.location.lat), Number(user.location.lng)]
      : null;
  const center = livePosition ? [livePosition.lat, livePosition.lng] : savedCenter || HARARE_CENTER;
  const selectedShortcut =
    HOME_SHORTCUTS.find((category) => category.id === selectedCategory) || HOME_SHORTCUTS[0];
  const deliveryUrl = selectedShortcut.category
    ? `/deliveries/new?category=${selectedShortcut.category}`
    : '/deliveries/new';

  useEffect(() => {
    if (!navigator.geolocation) {
      setLocationError('This browser does not support live location. Showing the saved or default map area.');
      return undefined;
    }

    const watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (!Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) {
          setLocationError('The device returned an invalid location. Showing the saved or default map area.');
          return;
        }
        setLivePosition({
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: coords.accuracy,
        });
        setLocationError('');
      },
      (error) => setLocationError(locationErrorMessage(error.code)),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  const markers = useMemo(() => {
    const pins = [];
    if (livePosition) {
      pins.push({
        id: 'you',
        lat: livePosition.lat,
        lng: livePosition.lng,
        tone: 'brand',
        label: 'You',
        title: 'Your live location',
        isCurrentLocation: true,
      });
    } else if (user.location) {
      const lat = Number(user.location.lat);
      const lng = Number(user.location.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        pins.push({ id: 'you', lat, lng, tone: 'brand', label: 'You', title: 'Your saved location' });
      }
    }

    deliveries.slice(0, 6).forEach((delivery) => {
      [['Pickup', delivery.pickup, 'brand'], ['Drop-off', delivery.dropoff, 'rose']].forEach(
        ([label, stop, tone]) => {
          const [lng, lat] = stop?.coordinates || [];
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            pins.push({
              id: `${delivery._id}-${label}`,
              lat,
              lng,
              tone,
              label,
              title: delivery.title,
              stopLabel: label,
              address: stop.address || stop.area,
            });
          }
        }
      );
    });
    return pins;
  }, [deliveries, livePosition, user.location]);

  const stopFollowing = useCallback(() => setFollowLocation(false), []);
  const resumeFollowing = useCallback(() => setFollowLocation(true), []);

  const openDelivery = (delivery) =>
    delivery.status === 'bidding' ? `/bids/${delivery._id}` : `/deliveries/${delivery._id}`;

  return (
    <div className="client-map-home relative h-full min-h-0 overflow-hidden bg-[#0F1420] text-white">
      <div className="absolute inset-x-0 top-0 h-[56dvh] lg:inset-0 lg:h-auto">
        <Suspense fallback={<div className="map-loading-surface h-full w-full bg-[#0F1420]" />}>
          <MapCanvas
            markers={markers}
            center={center}
            zoom={15}
            fitBounds={false}
            location={livePosition}
            locationAccuracy={livePosition?.accuracy}
            showControls
            followLocation={followLocation}
            onLocate={resumeFollowing}
            onMapDrag={stopFollowing}
            onSelect={setSelectedPin}
          />
        </Suspense>
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 p-4 pt-[calc(env(safe-area-inset-top)_+_1rem)]">
        <div className="pointer-events-auto flex items-center justify-between">
          <button
            type="button"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="client-map-menu"
            onClick={() => setMenuOpen((open) => !open)}
            className="map-chrome relative flex h-12 w-12 items-center justify-center rounded-full bg-[#1c1c1e] text-white shadow-xl"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
            </svg>
          </button>
          <Link
            to={deliveryUrl}
            className="map-chrome flex items-center gap-2 rounded-full bg-[#1c1c1e] px-4 py-2.5 text-white shadow-xl"
            aria-label="Choose pickup area"
          >
            <span className="text-xs font-semibold">{areaLabel}</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        </div>

        {locationError && (
          <p
            role="status"
            className="map-chrome pointer-events-auto mt-3 max-w-sm rounded-xl border border-white/10 bg-[#1c1c1e]/95 px-3 py-2 text-xs leading-relaxed text-gray-300 shadow-xl"
          >
            {locationError}
          </p>
        )}

        {menuOpen && (
          <div
            id="client-map-menu"
            className="map-chrome pointer-events-auto absolute left-4 top-[calc(env(safe-area-inset-top)_+_5rem)] w-56 rounded-2xl border border-white/10 bg-[#1c1c1e] p-2 text-sm shadow-xl"
          >
            <p className="px-3 py-2 text-xs font-medium text-gray-400">{user.name}</p>
            <Link
              to={deliveryUrl}
              onClick={() => setMenuOpen(false)}
              className="block rounded-xl px-3 py-2.5 font-semibold text-white hover:bg-white/10"
            >
              New delivery
            </Link>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="w-full rounded-xl px-3 py-2.5 text-left font-semibold text-gray-300 hover:bg-white/10"
            >
              Sign out
            </button>
          </div>
        )}

        <div className="pointer-events-none absolute left-1/2 top-[22dvh] w-max max-w-[calc(100%-2rem)] -translate-x-1/2 lg:top-[35dvh]">
          <div className="map-chrome pointer-events-auto flex items-center gap-3 rounded-xl border border-white/10 bg-[#1c1c1e]/90 px-4 py-3 text-white shadow-xl backdrop-blur-md">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Pickup point</p>
              <p className="max-w-[13rem] truncate text-sm font-bold">
                {pickupAddress || 'Choose a pickup point'}
              </p>
            </div>
            <Link
              to={deliveryUrl}
              aria-label="Set pickup point"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-800 text-lg text-gray-300"
            >
              ›
            </Link>
          </div>
        </div>

        {selectedPin && (
          <div className="map-chrome pointer-events-auto mx-auto mt-3 max-w-md rounded-xl border border-white/10 bg-[#17181c]/95 px-4 py-3 shadow-float backdrop-blur-xl lg:ml-4 lg:mr-auto">
            <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
              {selectedPin.stopLabel || 'Map pin'}
            </p>
            <p className="truncate text-sm font-semibold text-white">{selectedPin.title}</p>
            {selectedPin.address && <p className="truncate text-xs text-gray-400">{selectedPin.address}</p>}
          </div>
        )}
      </div>

      <div className="absolute inset-x-0 bottom-0 z-20 lg:bottom-4 lg:left-auto lg:right-4 lg:top-4 lg:w-[27rem]">
        <section className="map-sheet mx-auto flex h-[44dvh] w-full animate-sheet-up flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#121212] shadow-sheet lg:h-full lg:max-h-none lg:rounded-3xl">
          <div className="flex justify-center pt-2.5 lg:hidden">
            <div className="h-1 w-10 rounded-full bg-gray-600" />
          </div>

          <div className="px-5 pb-4 pt-4">
            <div className="scrollbar-hide flex gap-2 overflow-x-auto pb-1">
              {HOME_SHORTCUTS.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  aria-pressed={selectedCategory === category.id}
                  onClick={() => setSelectedCategory(category.id)}
                  className={`flex min-w-[5.25rem] shrink-0 flex-col items-start gap-1.5 rounded-2xl border px-3 py-3 text-left transition active:scale-[.98] ${
                    selectedCategory === category.id
                      ? 'map-category-selected border-blue-500/50 bg-[#2c2c6b] text-white'
                      : 'map-category border-white/[0.06] bg-[#1c1c1e] text-gray-200 hover:border-brand-500/50 hover:bg-[#24262b]'
                  }`}
                >
                  <span className="flex items-center gap-1 text-xl" aria-hidden="true">
                    <span>🏍️</span>
                    {category.id !== 'bike' && <span className="text-base">{CATEGORY_ICONS[category.id]}</span>}
                  </span>
                  <span className="text-[11px] font-semibold">
                    {category.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="px-5 pb-4">
            <Link
              to={deliveryUrl}
              className="map-search flex items-center gap-3 rounded-2xl bg-[#1c1c1e] px-4 py-3 ring-1 ring-white/[0.05] transition hover:bg-[#24262b]"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-xl" aria-hidden="true">
                {selectedShortcut.id === 'bike' ? '🏍️' : `🏍️${CATEGORY_ICONS[selectedShortcut.id]}`}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-gray-100">
                  Continue with {selectedShortcut.label}
                </span>
                <span className="block truncate text-[11px] text-gray-400">
                  {selectedShortcut.description}
                </span>
              </span>
              <span className="text-lg text-gray-500" aria-hidden="true">›</span>
            </Link>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto border-t border-white/[0.06] px-5 pb-5 pt-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-white">Recent deliveries</h2>
            </div>

            {error && <Notice tone="error">{error}</Notice>}
            {!error && deliveries.length === 0 ? (
              <div className="map-delivery-card flex flex-col items-center gap-3 rounded-2xl bg-[#1c1c1e] px-5 py-8 text-center">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-500/10 text-xl">📦</span>
                <h3 className="text-sm font-semibold text-white">No deliveries yet</h3>
                <p className="max-w-xs text-xs leading-relaxed text-gray-400">
                  Post your first parcel and riders nearby can send you their price.
                </p>
                <button type="button" onClick={() => navigate(deliveryUrl)} className="btn-primary">
                  Post a delivery
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {deliveries.slice(0, 6).map((delivery) => (
                  <Link
                    key={delivery._id}
                    to={openDelivery(delivery)}
                    className="map-delivery-card flex items-center gap-3 rounded-2xl bg-[#1c1c1e] p-3 transition hover:bg-[#24262b]"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.06] text-xs font-bold text-brand-200">
                      {CATEGORY_OPTIONS.find((item) => item.id === delivery.parcelCategory)?.label.charAt(0) || 'P'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">{delivery.title}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-gray-400">
                        {delivery.pickup?.area || delivery.pickup?.address || 'Pickup'} → {delivery.dropoff?.area || delivery.dropoff?.address || 'Drop-off'}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10px] font-semibold text-gray-400">
                      {statusLabel[delivery.status] || delivery.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
