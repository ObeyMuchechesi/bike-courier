import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import AddressPicker from '../components/AddressPicker';
import { Notice, PageHeader } from '../components/ui';
import { money } from '../lib/format';

const emptyStop = { address: '', lat: null, lng: null };

export default function PostDelivery() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    title: '',
    description: '',
    weight: '',
    dimensions: '',
    offeredAmount: '',
    biddingMinutes: 60,
  });
  const [pickup, setPickup] = useState(emptyStop);
  const [dropoff, setDropoff] = useState(emptyStop);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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

    setBusy(true);
    try {
      const { data } = await api.post('/deliveries', {
        ...form,
        offeredAmount: form.offeredAmount === '' ? undefined : Number(form.offeredAmount),
        biddingMinutes: Number(form.biddingMinutes),
        pickup: { address: pickup.address, coordinates: { lat: pickup.lat, lng: pickup.lng } },
        dropoff: { address: dropoff.address, coordinates: { lat: dropoff.lat, lng: dropoff.lng } },
      });
      navigate(`/deliveries/${data.delivery._id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not post the delivery.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="New delivery"
        title="What are we moving?"
        description="Posting is free. Riders nearby will send their price and you choose the best one."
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
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              className="input"
              placeholder="e.g. Small parcel to Avondale"
              maxLength={120}
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="weight">
                Weight (optional)
              </label>
              <input
                id="weight"
                value={form.weight}
                onChange={(event) => setForm({ ...form, weight: event.target.value })}
                className="input"
                placeholder="2 kg"
              />
            </div>
            <div>
              <label className="label" htmlFor="dimensions">
                Size (optional)
              </label>
              <input
                id="dimensions"
                value={form.dimensions}
                onChange={(event) => setForm({ ...form, dimensions: event.target.value })}
                className="input"
                placeholder="30 × 20 × 15 cm"
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="description">
              Description (optional)
            </label>
            <textarea
              id="description"
              rows="3"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              className="input resize-none"
              placeholder="Fragile, keep upright. Ask for Tino at reception."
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
          <Notice tone="info">
            Riders see the area and distance for free. They spend {money(0.25)} to reveal the exact
            addresses and your phone number.
          </Notice>
        </div>

        <div className="card space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">Pricing & timing</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="budget">
                Budget (optional)
              </label>
              <input
                id="budget"
                type="number"
                min="0"
                step="0.01"
                value={form.offeredAmount}
                onChange={(event) => setForm({ ...form, offeredAmount: event.target.value })}
                className="input"
                placeholder="5.00"
              />
              <p className="mt-1 text-xs text-slate-500">Leave blank to let riders pitch freely.</p>
            </div>
            <div>
              <label className="label" htmlFor="window">
                Bidding window
              </label>
              <select
                id="window"
                value={form.biddingMinutes}
                onChange={(event) => setForm({ ...form, biddingMinutes: event.target.value })}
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
