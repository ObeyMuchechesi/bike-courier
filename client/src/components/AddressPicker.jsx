import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { api } from '../api/client';
import { Modal } from './ui';

const MapCanvas = lazy(() => import('./MapCanvas'));
const HARARE_CENTER = [-17.8292, 31.0522];

const locationErrorMessage = (code) => {
  if (code === 1) return 'Location permission was denied. Allow it in your browser settings.';
  if (code === 2) return 'Could not determine your location. Check device location services and try again.';
  return 'Location request timed out. Try again.';
};

/**
 * Address field with OpenStreetMap lookup. A stop is only valid once the user
 * picks a result (or shares their GPS), because every delivery needs coordinates.
 */
export default function AddressPicker({ label, value, onChange, placeholder, hint, location }) {
  const [query, setQuery] = useState(value?.address || '');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [pinPickerOpen, setPinPickerOpen] = useState(false);
  const [deviceCenter, setDeviceCenter] = useState(null);
  const [error, setError] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const timer = useRef(null);
  const searchRequest = useRef(0);
  const resultsId = useId();

  useEffect(() => {
    setQuery(value?.address || '');
  }, [value?.address]);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      searchRequest.current += 1;
    },
    []
  );

  const search = (text) => {
    const requestId = ++searchRequest.current;
    setLocating(false);
    setGpsAccuracy(null);
    setQuery(text);
    setError('');
    setActiveIndex(-1);
    onChange({ address: text, lat: null, lng: null });
    setOpen(true);
    clearTimeout(timer.current);

    if (text.trim().length < 3) {
      setResults([]);
      setBusy(false);
      return;
    }

    timer.current = setTimeout(async () => {
      setBusy(true);
      try {
        const params = { q: text };
        if (Number.isFinite(Number(location?.lat)) && Number.isFinite(Number(location?.lng))) {
          params.lat = location.lat;
          params.lng = location.lng;
        }
        const { data } = await api.get('/geo/search', { params });
        if (requestId !== searchRequest.current) return;
        if (data.warning) {
          setResults([]);
          setError('Address search is temporarily unavailable. Try again or use your location.');
          return;
        }
        setResults(data.results || []);
        if (!data.results?.length) setError('No matches. Try a suburb or landmark.');
      } catch {
        if (requestId !== searchRequest.current) return;
        setResults([]);
        setError('Address search is unavailable right now. Share your location instead.');
      } finally {
        if (requestId === searchRequest.current) setBusy(false);
      }
    }, 450);
  };

  const choose = (result) => {
    searchRequest.current += 1;
    clearTimeout(timer.current);
    setBusy(false);
    setLocating(false);
    setGpsAccuracy(null);
    setError('');
    setActiveIndex(-1);
    onChange({ address: result.label, lat: result.lat, lng: result.lng });
    setQuery(result.label);
    setResults([]);
    setOpen(false);
  };

  const useGps = () => {
    const requestId = ++searchRequest.current;
    clearTimeout(timer.current);
    setBusy(false);
    setResults([]);
    setOpen(false);
    setGpsAccuracy(null);
    if (!navigator.geolocation) {
      setLocating(false);
      setError('This browser cannot share a location.');
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const accuracy = Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null;
        let address = '';
        let addressWarning = '';
        try {
          const { data } = await api.get('/geo/reverse', { params: { lat, lng } });
          address = data.label || '';
        } catch {
          addressWarning = 'Location pinned, but its address could not be looked up.';
        }
        if (requestId !== searchRequest.current) return;
        if (!address && !addressWarning) {
          addressWarning = 'Location pinned, but its address could not be looked up.';
        }
        const finalAddress = address || 'My current location';
        onChange({ address: finalAddress, lat, lng });
        setQuery(finalAddress);
        setOpen(false);
        setGpsAccuracy(accuracy);
        setError([
          accuracy != null && accuracy > 100
            ? `GPS accuracy is about ±${Math.round(accuracy)} m. Adjust the pin on the map if it looks misplaced.`
            : '',
          addressWarning,
        ]
          .filter(Boolean)
          .join(' '));
        setActiveIndex(-1);
        setLocating(false);
      },
      (error) => {
        if (requestId !== searchRequest.current) return;
        setError(locationErrorMessage(error.code));
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const chooseMapPoint = async ({ lat, lng }) => {
    const requestId = ++searchRequest.current;
    setBusy(true);
    setError('');
    let address = '';
    try {
      const { data } = await api.get('/geo/reverse', { params: { lat, lng } });
      address = String(data.label || '').trim();
    } catch {
      address = '';
    }

    if (requestId !== searchRequest.current) return;
    const finalAddress = address || `Map pin near ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    onChange({ address: finalAddress, lat, lng });
    setQuery(finalAddress);
    setGpsAccuracy(null);
    setResults([]);
    setOpen(false);
    setBusy(false);
    setPinPickerOpen(false);
    setError(address ? '' : 'Map pin saved, but address lookup failed. Check the pin before posting.');
  };

  const closePinPicker = () => {
    searchRequest.current += 1;
    setBusy(false);
    setPinPickerOpen(false);
  };

  const openPinPicker = () => {
    const savedLocation =
      Number.isFinite(Number(location?.lat)) && Number.isFinite(Number(location?.lng))
        ? [Number(location.lat), Number(location.lng)]
        : null;
    if (pinned || savedLocation || deviceCenter) {
      setPinPickerOpen(true);
      return;
    }
    if (!navigator.geolocation) {
      setError('Location access is unavailable. The map will start near Harare; move it to your area.');
      setPinPickerOpen(true);
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setDeviceCenter([coords.latitude, coords.longitude]);
        setLocating(false);
        setPinPickerOpen(true);
      },
      () => {
        setError('Could not get GPS. The map will start near Harare; move it to your area.');
        setLocating(false);
        setPinPickerOpen(true);
      },
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 10000 }
    );
  };

  const pinned = value?.lat != null && value?.lng != null;
  const savedCenter =
    Number.isFinite(Number(location?.lat)) && Number.isFinite(Number(location?.lng))
      ? [Number(location.lat), Number(location.lng)]
      : null;
  const pinCenter =
    pinned && Number.isFinite(Number(value.lat)) && Number.isFinite(Number(value.lng))
      ? [Number(value.lat), Number(value.lng)]
      : savedCenter || deviceCenter || HARARE_CENTER;

  return (
    <div className="relative">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label className="label mb-0">{label}</label>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={useGps}
            disabled={locating}
            className="text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-60"
          >
            {locating ? 'Locating…' : 'Use my location'}
          </button>
          <button
            type="button"
            onClick={openPinPicker}
            disabled={locating}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            {locating ? 'Finding you…' : 'Choose on map'}
          </button>
        </div>
      </div>

      <input
        value={query}
        onChange={(event) => search(event.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setOpen(false);
          } else if (event.key === 'ArrowDown' && results.length > 0) {
            event.preventDefault();
            setOpen(true);
            setActiveIndex((index) => Math.min(index + 1, results.length - 1));
          } else if (event.key === 'ArrowUp' && results.length > 0) {
            event.preventDefault();
            setActiveIndex((index) => Math.max(index - 1, 0));
          } else if (event.key === 'Enter' && open && activeIndex >= 0) {
            event.preventDefault();
            choose(results[activeIndex]);
          }
        }}
        placeholder={placeholder || 'Search an address, suburb or landmark'}
        className={`input ${pinned ? 'ring-emerald-400' : ''}`}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && (busy || results.length > 0)}
        aria-controls={resultsId}
        aria-activedescendant={activeIndex >= 0 ? `${resultsId}-${activeIndex}` : undefined}
        autoComplete="off"
      />

      {open && (busy || results.length > 0) && (
        <ul id={resultsId} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl bg-white p-1 shadow-xl ring-1 ring-slate-200">
          {busy && <li role="status" className="px-3 py-2 text-sm text-slate-500">Searching…</li>}
          {results.map((result, index) => (
            <li key={`${result.lat},${result.lng},${result.label}`}>
              <button
                id={`${resultsId}-${index}`}
                type="button"
                role="option"
                aria-selected={activeIndex === index}
                onPointerDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(result)}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50 ${
                  activeIndex === index ? 'bg-emerald-50' : ''
                }`}
              >
                {result.label}
              </button>
            </li>
          ))}
        </ul>
      )}

      {pinned ? (
        <div className="mt-1.5 text-xs">
          <p className="text-emerald-700">
            Pinned at {Number(value.lat).toFixed(4)}, {Number(value.lng).toFixed(4)}
            {gpsAccuracy != null ? ` · GPS accuracy ±${Math.round(gpsAccuracy)} m` : ''}
          </p>
          {error && <p role="status" className="mt-1 text-amber-700">{error}</p>}
        </div>
      ) : (
        <p className={`mt-1.5 text-xs ${error ? 'text-rose-600' : 'text-slate-500'}`}>
          {error || hint || 'Pick a result so riders get an exact pin.'}
        </p>
      )}

      <Modal
        open={pinPickerOpen}
        onClose={closePinPicker}
        title={`Choose ${label.toLowerCase()} on the map`}
        description="Tap the map or pan it under the pin, then confirm the location."
        footer={
          <button type="button" onClick={closePinPicker} className="btn-ghost w-full">
            Cancel
          </button>
        }
      >
        <div className="h-[55dvh] min-h-72 overflow-hidden rounded-2xl">
          <Suspense fallback={<div className="h-full w-full bg-slate-100" />}>
            <MapCanvas
              center={pinCenter}
              zoom={15}
              fitBounds={false}
              followLocation={false}
              className="h-full w-full"
              onPickLocation={chooseMapPoint}
            />
          </Suspense>
        </div>
      </Modal>
    </div>
  );
}
