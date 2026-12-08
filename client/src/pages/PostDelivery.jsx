import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import AddressPicker from '../components/AddressPicker';
import { Notice, PageHeader } from '../components/ui';
import { CATEGORY_OPTIONS, duration, km, money } from '../lib/format';

const MapCanvas = lazy(() => import('../components/MapCanvas'));
const emptyStop = { address: '', lat: null, lng: null };
const MAX_WEIGHT_KG = 10;

export default function PostDelivery() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedCategory = searchParams.get('category');
  const initialCategory = CATEGORY_OPTIONS.some((category) => category.id === requestedCategory)
    ? requestedCategory
    : 'small_parcel';
  const [form, setForm] = useState({
    title: '',
    description: '',
    parcelCategory: initialCategory,
    weightKg: '',
    lengthCm: '',
    widthCm: '',
    heightCm: '',
    isFragile: false,
    requiresInsulatedBag: false,
    offeredAmount: '',
    biddingMinutes: 60,
  });
  const [pickup, setPickup] = useState(emptyStop);
  const [dropoff, setDropoff] = useState(emptyStop);
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selectedCategory = CATEGORY_OPTIONS.find((category) => category.id === form.parcelCategory);
  const mapMarkers = [];
  if (
    pickup.lat != null &&
    pickup.lng != null &&
    Number.isFinite(Number(pickup.lat)) &&
    Number.isFinite(Number(pickup.lng))
  ) {
    mapMarkers.push({ id: 'pickup', lat: Number(pickup.lat), lng: Number(pickup.lng), tone: 'brand', label: 'P' });
  }
  if (
    dropoff.lat != null &&
    dropoff.lng != null &&
    Number.isFinite(Number(dropoff.lat)) &&
    Number.isFinite(Number(dropoff.lng))
  ) {
    mapMarkers.push({ id: 'dropoff', lat: Number(dropoff.lat), lng: Number(dropoff.lng), tone: 'rose', label: 'D' });
  }

  useEffect(() => {
    if (pickup.lat == null || dropoff.lat == null) {
      setQuote(null);
      return undefined;
    }
    let cancelled = false;
    api
      .get('/deliveries/quote', {
        params: {
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          dropoffLat: dropoff.lat,
          dropoffLng: dropoff.lng,
          category: form.parcelCategory,
        },
      })
      .then(({ data }) => !cancelled && setQuote(data))
      .catch(() => !cancelled && setQuote(null));
    return () => {
      cancelled = true;
    };
  }, [pickup.lat, pickup.lng, dropoff.lat, dropoff.lng, form.parcelCategory]);

  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  const nudgeBudget = (delta) => {
    const base =
      form.offeredAmount === ''
        ? Number(quote?.suggested?.recommended ?? 5)
        : Number(form.offeredAmount) || 0;
    const next = Math.min(100, Math.max(0.5, Math.round((base + delta) * 100) / 100));
    set({ offeredAmount: String(next) });
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');

    if (pickup.lat == null || pickup.lng == null) {
      setError('Pick the pickup address from the search results so it can be mapped.');
      return;
    }
    if (dropoff.lat == null || dropoff.lng == null) {
      setError('Pick the dropoff address from the search results so it can be mapped.');
      return;
    }
    if (!(Number(form.weightKg) > 0)) {
      setError('Enter the parcel weight in kilograms.');
      return;
    }
    if (Number(form.weightKg) > MAX_WEIGHT_KG) {
      setError(`Bikes carry up to ${MAX_WEIGHT_KG} kg. Split the load or use a van.`);
      return;
    }

    setBusy(true);
    try {
      const dimensions =
        form.lengthCm || form.widthCm || form.heightCm
          ? {
              lengthCm: form.lengthCm === '' ? undefined : Number(form.lengthCm),
              widthCm: form.widthCm === '' ? undefined : Number(form.widthCm),
              heightCm: form.heightCm === '' ? undefined : Number(form.heightCm),
            }
          : undefined;

      const { data } = await api.post('/deliveries', {
        title: form.title,
        description: form.description,
        parcelCategory: form.parcelCategory,
        weightKg: Number(form.weightKg),
        dimensions,
        isFragile: form.isFragile,
        requiresInsulatedBag: form.requiresInsulatedBag,
        offeredAmount: form.offeredAmount === '' ? undefined : Number(form.offeredAmount),
        biddingMinutes: Number(form.biddingMinutes),
        pickup: { address: pickup.address, coordinates: { lat: pickup.lat, lng: pickup.lng } },
        dropoff: { address: dropoff.address, coordinates: { lat: dropoff.lat, lng: dropoff.lng } },
      });
      navigate(`/bids/${data.delivery._id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not post the delivery.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="🏍️ Motorbike courier"
        title={`Plan your ${selectedCategory?.label.toLowerCase() || 'delivery'}`}
        description="Set pickup and drop-off, add any handling details, then compare bids from nearby motorbike riders."
      />

      <form onSubmit={submit} className="space-y-5">
        <div className="card space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">The parcel</h2>
          <div>
            <label className="label" htmlFor="title">
              Title
            </label>
            <input
              id="title"
              value={form.title}
              onChange={(event) => set({ title: event.target.value })}
              className="input"
              placeholder="e.g. Small parcel to Avondale"
              maxLength={120}
              required
            />
          </div>

          <div>
            <span className="label">Category</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CATEGORY_OPTIONS.map((option) => {
                const active = form.parcelCategory === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => set({ parcelCategory: option.id })}
                    className={`rounded-xl px-3 py-2 text-left text-sm ring-1 transition ${
                      active ? 'bg-emerald-50 font-semibold text-emerald-800 ring-2 ring-emerald-500' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {option.label}
                    <span className="mt-0.5 block text-[11px] font-normal text-slate-500">{option.hint}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="weight">
                Weight (kg)
              </label>
              <input
                id="weight"
                type="number"
                min="0.1"
                max={MAX_WEIGHT_KG}
                step="0.1"
                value={form.weightKg}
                onChange={(event) => set({ weightKg: event.target.value })}
                className="input"
                placeholder="2"
                required
              />
              <p className="mt-1 text-xs text-slate-500">Bike limit: {MAX_WEIGHT_KG} kg.</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                ['lengthCm', 'L'],
                ['widthCm', 'W'],
                ['heightCm', 'H'],
              ].map(([field, label]) => (
                <div key={field}>
                  <label className="label" htmlFor={field}>
                    {label} (cm)
                  </label>
                  <input
                    id={field}
                    type="number"
                    min="1"
                    max="200"
                    value={form[field]}
                    onChange={(event) => set({ [field]: event.target.value })}
                    className="input px-2"
                    placeholder="—"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-5">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.isFragile || form.parcelCategory === 'fragile'}
                onChange={(event) => set({ isFragile: event.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                disabled={form.parcelCategory === 'fragile'}
              />
              Fragile — strapped and carried upright
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.requiresInsulatedBag || form.parcelCategory === 'food'}
                onChange={(event) => set({ requiresInsulatedBag: event.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                disabled={form.parcelCategory === 'food'}
              />
              Needs an insulated box
            </label>
          </div>

          <div>
            <label className="label" htmlFor="description">
              Description (optional)
            </label>
            <textarea
              id="description"
              rows="3"
              value={form.description}
              onChange={(event) => set({ description: event.target.value })}
              className="input resize-none"
              placeholder="Keep upright. Ask for Tino at reception."
              maxLength={1000}
            />
          </div>
        </div>

        <div className="card space-y-6 p-6">
          <h2 className="text-base font-bold text-slate-900">Route</h2>
          <AddressPicker
            label="Pickup"
            value={pickup}
            onChange={setPickup}
            placeholder="Search the pickup address"
          />
          <AddressPicker
            label="Dropoff"
            value={dropoff}
            onChange={setDropoff}
            placeholder="Search the dropoff address"
          />
          {mapMarkers.length > 0 && (
            <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200">
              <Suspense fallback={<div className="h-[240px] w-full bg-slate-100" />}>
                <MapCanvas markers={mapMarkers} height={240} zoom={14} showControls />
              </Suspense>
              <div className="flex gap-4 bg-white px-3 py-2 text-[11px] text-slate-500">
                {mapMarkers.some((marker) => marker.id === 'pickup') && (
                  <span><strong className="text-brand-600">P</strong> Pickup pin</span>
                )}
                {mapMarkers.some((marker) => marker.id === 'dropoff') && (
                  <span><strong className="text-rose-600">D</strong> Drop-off pin</span>
                )}
              </div>
            </div>
          )}
          {quote && (
            <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">
                {km(quote.distanceKm)} · about {duration(quote.minutes)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Suggested budget {money(quote.suggested.min)} – {money(quote.suggested.max)}
                {quote.source === 'estimate' ? ' (estimated route)' : ''}
              </p>
              <button
                type="button"
                onClick={() => set({ offeredAmount: String(quote.suggested.recommended) })}
                className="mt-2 text-xs font-semibold text-emerald-700 hover:underline"
              >
                Use {money(quote.suggested.recommended)}
              </button>
            </div>
          )}
          <Notice tone="info">
            Riders see the area, weight and distance for free. They spend {money(0.25)} to reveal the
            exact addresses and your phone number.
          </Notice>
        </div>

        <div className="card space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">Pricing & timing</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <span className="label">Your budget (optional)</span>
              <div className="rounded-3xl bg-slate-100 p-3 text-center">
                <div className="flex items-center justify-center gap-4">
                  <button
                    type="button"
                    onClick={() => nudgeBudget(-0.5)}
                    className="grid h-11 w-11 place-items-center rounded-full bg-white text-xl font-bold text-slate-900 shadow-card transition active:scale-95"
                    aria-label="Lower budget"
                  >
                    −
                  </button>
                  <div className="min-w-[5.5rem]">
                    <p className="text-2xl font-extrabold tracking-tight text-slate-900">
                      {form.offeredAmount === '' ? 'Open' : money(Number(form.offeredAmount) || 0)}
                    </p>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      {form.offeredAmount === '' ? 'riders pitch' : 'USD'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => nudgeBudget(0.5)}
                    className="grid h-11 w-11 place-items-center rounded-full bg-white text-xl font-bold text-slate-900 shadow-card transition active:scale-95"
                    aria-label="Raise budget"
                  >
                    +
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-center gap-3">
                  {quote && (
                    <button
                      type="button"
                      onClick={() => set({ offeredAmount: String(quote.suggested.recommended) })}
                      className="text-[11px] font-semibold text-brand-700 hover:underline"
                    >
                      Suggested {money(quote.suggested.recommended)}
                    </button>
                  )}
                  {form.offeredAmount !== '' && (
                    <button
                      type="button"
                      onClick={() => set({ offeredAmount: '' })}
                      className="text-[11px] font-semibold text-slate-500 hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs text-slate-500">Leave it open to let riders pitch freely.</p>
            </div>
            <div>
              <label className="label" htmlFor="window">
                Bidding window
              </label>
              <select
                id="window"
                value={form.biddingMinutes}
                onChange={(event) => set({ biddingMinutes: event.target.value })}
                className="input"
              >
                <option value={30}>30 minutes</option>
                <option value={60}>1 hour</option>
                <option value={120}>2 hours</option>
                <option value={240}>4 hours</option>
                <option value={720}>12 hours</option>
              </select>
            </div>
          </div>
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex items-center justify-end gap-3">
          <button type="button" onClick={() => navigate(-1)} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? 'Posting…' : 'Post delivery'}
          </button>
        </div>
      </form>
    </div>
  );
}
