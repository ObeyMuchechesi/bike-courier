import { useEffect, useState } from 'react';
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
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (location) setCenter(location);
  }, [location]);

  const search = async () => {
    setBusy(true);
    setError('');
    setResults([]);
    try {
      const point = center || (await currentLocation());
      setCenter(point);
      const { data } = await api.get('/geo/outlets', {
        params: { ...point, q: query.trim(), limit: 10 },
      });
      setResults(data.results || []);
      if (!data.results?.length) setError('No nearby outlets found. Enter the outlet and address manually.');
    } catch (err) {
      setError(errorMessage(err, 'Could not search nearby outlets. Enter the outlet manually.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-4">
      <label className="label" htmlFor="food-outlet-search">
        Find a nearby food outlet
      </label>
      <div className="flex gap-2">
        <input
          id="food-outlet-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              search();
            }
          }}
          className="input min-w-0"
          placeholder="Search by restaurant or outlet name"
          maxLength={80}
        />
        <button type="button" onClick={search} disabled={busy} className="btn-ghost shrink-0">
          {busy ? 'Searching…' : 'Search'}
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Search is based on your saved or current location and may not list every Zimbabwe outlet. You can enter
        any outlet and branch manually below.
      </p>
      {error && <p role="status" className="text-xs text-amber-800">{error}</p>}
      {results.length > 0 && (
        <ul className="max-h-56 divide-y divide-slate-200 overflow-y-auto rounded-lg bg-white ring-1 ring-slate-200">
          {results.map((outlet) => (
            <li key={outlet.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect(outlet);
                  setResults([]);
                  setQuery(outlet.name);
                }}
                className="w-full px-3 py-2.5 text-left hover:bg-emerald-50"
              >
                <span className="block text-sm font-semibold text-slate-900">{outlet.name}</span>
                {outlet.address && <span className="block text-xs text-slate-500">{outlet.address}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
