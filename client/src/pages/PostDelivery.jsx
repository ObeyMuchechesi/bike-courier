import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import AddressPicker from '../components/AddressPicker';
import FoodOutletSearch from '../components/FoodOutletSearch';
import { Notice, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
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
    urgency: 'standard',
    foodOrderMode: 'ready_pickup',
    foodOutletName: '',
    foodItems: '',
  });
  const { user } = useAuth();
  const [pickup, setPickup] = useState(emptyStop);
  const [dropoff, setDropoff] = useState(emptyStop);
  const [pickupDetails, setPickupDetails] = useState('');
  const [dropoffDetails, setDropoffDetails] = useState('');
  const [pickupContactName, setPickupContactName] = useState('');
  const [pickupContactPhone, setPickupContactPhone] = useState('');
  const [dropoffContactName, setDropoffContactName] = useState('');
  const [dropoffContactPhone, setDropoffContactPhone] = useState('');
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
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
          urgency: form.urgency,
        },
      })
      .then(({ data }) => {
        if (cancelled) return;
        setQuote(data);
        setQuoteError('');
      })
      .catch((err) => {
        if (cancelled) return;
        setQuote(null);
        setQuoteError(errorMessage(err, 'Could not calculate the starting fare.'));
      });
    return () => {
      cancelled = true;
    };
  }, [pickup.lat, pickup.lng, dropoff.lat, dropoff.lng, form.parcelCategory, form.urgency]);

  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (user?.name) {
      setPickupContactName((current) => current || user.name);
      setDropoffContactName((current) => current || user.name);
    }
    if (user?.phone) {
      setPickupContactPhone((current) => current || user.phone);
      setDropoffContactPhone((current) => current || user.phone);
    }
  }, [user?.name, user?.phone]);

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
    const fixedWeightCategory = ['food', 'medicine'].includes(form.parcelCategory);
    if (!fixedWeightCategory && !(Number(form.weightKg) > 0)) {
      setError('Enter the parcel weight in kilograms.');
      return;
    }
    if (!fixedWeightCategory && Number(form.weightKg) > MAX_WEIGHT_KG) {
      setError(`Bikes carry up to ${MAX_WEIGHT_KG} kg. Split the load or use a van.`);
      return;
    }
    if (pickupContactPhone.replace(/\D/g, '').length < 10 || dropoffContactPhone.replace(/\D/g, '').length < 10) {
      setError('Enter a reachable phone number for both pickup and drop-off contacts.');
      return;
    }
    if (form.parcelCategory === 'food' && form.foodOutletName.trim().length < 2) {
      setError('Choose an outlet from the nearby search or enter its name manually.');
      return;
    }
    if (form.parcelCategory === 'food' && form.foodOrderMode === 'rider_purchase' && form.foodItems.trim().length < 2) {
      setError('List the food items the rider should buy.');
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
        urgency: form.urgency,
        foodOrderMode: form.foodOrderMode,
        foodOutletName: form.foodOutletName,
        foodItems: form.foodItems,
        weightKg: fixedWeightCategory ? 1 : Number(form.weightKg),
        dimensions,
        isFragile: form.isFragile,
        requiresInsulatedBag: form.requiresInsulatedBag,
        pickup: {
          address: [pickupDetails.trim(), pickup.address].filter(Boolean).join(', '),
          coordinates: { lat: pickup.lat, lng: pickup.lng },
          contactName: pickupContactName,
          contactPhone: pickupContactPhone,
        },
        dropoff: {
          address: [dropoffDetails.trim(), dropoff.address].filter(Boolean).join(', '),
          coordinates: { lat: dropoff.lat, lng: dropoff.lng },
          contactName: dropoffContactName,
          contactPhone: dropoffContactPhone,
        },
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
        description="Set your route and urgency. The starting fare is calculated automatically; compare offers from nearby riders."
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

          {form.parcelCategory === 'food' && (
            <div className="space-y-4 rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
              <div>
                <span className="label">Food request</span>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    ['ready_pickup', 'Collect a ready order'],
                    ['rider_purchase', 'Rider buys the items'],
                  ].map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => set({ foodOrderMode: mode })}
                      aria-pressed={form.foodOrderMode === mode}
                      className={`rounded-xl px-3 py-3 text-left text-sm font-semibold ring-1 ${
                        form.foodOrderMode === mode
                          ? 'bg-white text-emerald-800 ring-emerald-500'
                          : 'bg-white/60 text-slate-700 ring-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <FoodOutletSearch
                location={user?.location}
                onSelect={(outlet) => {
                  set({ foodOutletName: outlet.name });
                  setPickup({ address: outlet.address || outlet.name, lat: outlet.lat, lng: outlet.lng });
                }}
              />
              <div>
                <label className="label" htmlFor="food-outlet-name">Outlet or branch name</label>
                <input
                  id="food-outlet-name"
                  value={form.foodOutletName}
                  onChange={(event) => set({ foodOutletName: event.target.value })}
                  className="input"
                  placeholder="e.g. restaurant and branch"
                  maxLength={120}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="food-items">
                  {form.foodOrderMode === 'rider_purchase' ? 'Items for the rider to buy' : 'Order details (optional)'}
                </label>
                <textarea
                  id="food-items"
                  rows="3"
                  value={form.foodItems}
                  onChange={(event) => set({ foodItems: event.target.value })}
                  className="input resize-none"
                  placeholder="List meals, quantities, and any special instructions"
                  maxLength={1000}
                  required={form.foodOrderMode === 'rider_purchase'}
                />
              </div>
              <Notice tone="info">
                Food costs are paid to the outlet directly, outside BikeCourier. Arrange payment with the outlet
                and rider; only the delivery fare is handled here.
              </Notice>
              <p className="text-xs font-medium text-emerald-800">
                Food requests are matched only with riders who have an insulated box. You choose from their offers.
              </p>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {!['food', 'medicine'].includes(form.parcelCategory) && (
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
            )}
            <div className={`grid grid-cols-3 gap-2 ${['food', 'medicine'].includes(form.parcelCategory) ? 'sm:col-span-2' : ''}`}>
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
            label={form.parcelCategory === 'food' ? 'Outlet pickup address' : 'Pickup'}
            value={pickup}
            onChange={setPickup}
            placeholder="Search the pickup address"
            location={user?.location}
            hint="Choose an OpenStreetMap result or pin. Map coverage varies; add a house number or landmark below if it is missing."
          />
          <label>
            <span className="label" htmlFor="pickup-details">Pickup house number, unit or landmark (optional)</span>
            <input
              id="pickup-details"
              value={pickupDetails}
              onChange={(event) => setPickupDetails(event.target.value)}
              className="input"
              maxLength={150}
              placeholder="e.g. House 14, blue gate, Unit 3"
            />
          </label>
          <AddressPicker
            label="Dropoff"
            value={dropoff}
            onChange={setDropoff}
            placeholder="Search the dropoff address"
            location={user?.location}
            hint="Search the address or choose the map pin. Add a house number or landmark below for the rider."
          />
          <label>
            <span className="label" htmlFor="dropoff-details">Drop-off house number, unit or landmark (optional)</span>
            <input
              id="dropoff-details"
              value={dropoffDetails}
              onChange={(event) => setDropoffDetails(event.target.value)}
              className="input"
              maxLength={150}
              placeholder="e.g. House 14, blue gate, Unit 3"
            />
          </label>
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
              <p className="mt-1 font-bold text-emerald-800">Starting fare: {money(quote.startingFare)}</p>
              <p className="mt-1 text-xs text-slate-500">
                Base {money(quote.baseFare)} · {form.urgency} surcharge {quote.surchargePercent}%
                {quote.source === 'estimate' ? ' · distance is estimated' : ''}
              </p>
            </div>
          )}
          {quoteError && <Notice tone="warning">{quoteError}</Notice>}
        </div>

        <div className="card space-y-4 p-6">
          <div>
            <h2 className="text-base font-bold text-slate-900">Pickup and drop-off contacts</h2>
            <p className="mt-1 text-sm text-slate-500">
              These phone numbers are visible only to you and the rider after a bid is accepted.
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-800">Pickup contact</h3>
              <label>
                <span className="label" htmlFor="pickup-contact-name">Name (optional)</span>
                <input id="pickup-contact-name" value={pickupContactName} onChange={(event) => setPickupContactName(event.target.value)} className="input" maxLength={80} />
              </label>
              <label>
                <span className="label" htmlFor="pickup-contact-phone">Phone number</span>
                <input id="pickup-contact-phone" type="tel" value={pickupContactPhone} onChange={(event) => setPickupContactPhone(event.target.value)} className="input" autoComplete="tel" required />
              </label>
            </div>
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-800">Drop-off contact</h3>
              <label>
                <span className="label" htmlFor="dropoff-contact-name">Name (optional)</span>
                <input id="dropoff-contact-name" value={dropoffContactName} onChange={(event) => setDropoffContactName(event.target.value)} className="input" maxLength={80} />
              </label>
              <label>
                <span className="label" htmlFor="dropoff-contact-phone">Phone number</span>
                <input id="dropoff-contact-phone" type="tel" value={dropoffContactPhone} onChange={(event) => setDropoffContactPhone(event.target.value)} className="input" autoComplete="tel" required />
              </label>
            </div>
          </div>
        </div>

        <div className="card space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">Price and urgency</h2>
          <div>
            <label className="label" htmlFor="urgency">How urgent is this delivery?</label>
            <select
              id="urgency"
              value={form.urgency}
              onChange={(event) => set({ urgency: event.target.value })}
              className="input"
            >
              <option value="standard">Standard · no surcharge</option>
              <option value="urgent">Urgent · 25% surcharge</option>
              <option value="express">Express · 50% surcharge</option>
            </select>
            <p className="mt-1 text-xs text-slate-500">
              Riders send offers around the calculated starting fare. You choose the rider and final price.
            </p>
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
