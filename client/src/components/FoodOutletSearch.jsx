import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api/client';

const currentLocation = () =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('This browser cannot share a location. Enter the outlet manually.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      () => reject(new Error('Could not get your location. Enter the outlet manually or allow location access.')),
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 10000 }
    );
  });

export default function FoodOutletSearch({ location, onSelect }) {
  const [center, setCenter] = useState(location || null);
  const [query, setQuery] = useState('');
  const [type, setType] = useState('restaurants');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const suppressSearch = useRef(false);

  useEffect(() => {
    if (location) setCenter(location);
  }, [location]);

  const searchAt = useCallback(async (point, term = query, placeType = type) => {
    const currentRequest = ++requestId.current;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.get('/geo/places', {
        params: { ...point, q: term.trim(), type: placeType, radiusMeters: 12000, limit: 20 },
      });
      if (currentRequest !== requestId.current) return;
      setResults(data.results || []);
      if (!data.results?.length) setError('No nearby places found. Enter the outlet and address manually.');
    } catch (err) {
      if (currentRequest !== requestId.current) return;
      setResults([]);
      setError(errorMessage(err, 'Could not search nearby places. Enter the outlet and address manually.'));
    } finally {
      if (currentRequest === requestId.current) setBusy(false);
    }
  }, [query, type]);

  useEffect(() => {
    if (!center) return undefined;
    if (suppressSearch.current) {
      suppressSearch.current = false;
      return undefined;
    }
    const timer = setTimeout(() => searchAt(center), query.trim().length ? 400 : 0);
    return () => {
      clearTimeout(timer);
      requestId.current += 1;
    };
  }, [center, query, searchAt]);

  useEffect(
    () => () => {
      requestId.current += 1;
    },
    []
  );

  const search = async () => {
    setError('');
    if (center) {
      await searchAt(center);
      return;
    }
    setBusy(true);
    try {
      setCenter(await currentLocation());
    } catch (err) {
      setError(errorMessage(err, err.message || 'Could not get your location.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-4">
      <label className="label" htmlFor="nearby-place-search">
        Search nearby restaurants and places
      </label>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <input
          id="nearby-place-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              search();
            }
          }}
          className="input min-w-0"
          placeholder="Filter by name, e.g. pharmacy or restaurant"
          maxLength={80}
        />
        <div className="flex gap-2">
          <select
            value={type}
            onChange={(event) => setType(event.target.value)}
            className="input min-w-0 flex-1 sm:w-36"
            aria-label="Nearby place type"
          >
            <option value="restaurants">Restaurants</option>
            <option value="pharmacies">Pharmacies</option>
            <option value="shops">Shops</option>
            <option value="places">All places</option>
          </select>
          <button type="button" onClick={search} disabled={busy} className="btn-ghost shrink-0">
            {busy ? 'Searching…' : center ? 'Refresh' : 'Find nearby'}
          </button>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Free OpenStreetMap lookup within 12 km. ©{' '}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          OpenStreetMap contributors
        </a>
        . Zimbabwe place coverage and opening details depend on community mapping; this is not live menu or stock
        availability.
      </p>
      {error && <p role="status" className="text-xs text-amber-800">{error}</p>}
      {results.length > 0 && (
        <ul className="max-h-56 divide-y divide-slate-200 overflow-y-auto rounded-lg bg-white ring-1 ring-slate-200">
          {results.map((place) => (
            <li key={place.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect(place);
                  requestId.current += 1;
                  suppressSearch.current = true;
                  setResults([]);
                  setQuery(place.name);
                }}
                className="w-full px-3 py-2.5 text-left hover:bg-emerald-50"
              >
                <span className="block text-sm font-semibold text-slate-900">{place.name}</span>
                {place.address && <span className="block text-xs text-slate-500">{place.address}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
