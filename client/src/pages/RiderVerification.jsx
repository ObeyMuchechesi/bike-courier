import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import DeliveryPhoto from '../components/DeliveryPhoto';
import { Notice, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { compressImage } from '../lib/image';

const FEATURES = [
  ['helmet', 'Helmet'],
  ['rear_carrier', 'Rear carrier'],
  ['lockable_box', 'Lockable box'],
  ['insulated_box', 'Insulated box'],
  ['phone_mount', 'Phone mount'],
  ['reflective_gear', 'Reflective gear'],
];

export default function RiderVerification() {
  const { user, refresh } = useAuth();
  const [form, setForm] = useState({
    idNumber: '',
    vehicleRegistration: '',
    bikeDetails: '',
    bikeFeatures: [],
    profilePhotoId: '',
    bikePhotoId: '',
  });
  const [status, setStatus] = useState(user?.riderVerification?.status || 'not_submitted');
  const [vehicleManaged, setVehicleManaged] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api
      .get('/rider-verification/me')
      .then(({ data }) => {
        const verification = data.verification || {};
        setStatus(verification.status || 'not_submitted');
        setRejectionReason(verification.rejectionReason || '');
        setVehicleManaged(Boolean(verification.vehicleManaged));
        setForm((current) => ({
          ...current,
          vehicleRegistration: verification.vehicleRegistration || '',
          bikeDetails: verification.bikeDetails || '',
          bikeFeatures: verification.bikeFeatures || [],
          profilePhotoId: verification.profilePhoto || '',
          bikePhotoId: verification.bikePhoto || '',
        }));
      })
      .catch((err) => setError(errorMessage(err, 'Could not load your verification details.')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (status !== 'pending') return undefined;
    const checkReview = async () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      try {
        const { data } = await api.get('/rider-verification/me');
        const nextStatus = data.verification?.status || 'not_submitted';
        if (nextStatus !== status) {
          setStatus(nextStatus);
          setRejectionReason(data.verification?.rejectionReason || '');
          await refresh();
        }
      } catch (err) {
        setError(errorMessage(err, 'Could not refresh your verification status.'));
      }
    };
    const timer = setInterval(checkReview, 15000);
    return () => clearInterval(timer);
  }, [refresh, status]);

  const uploadPhoto = async (event, kind) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(kind);
    setError('');
    setNotice('');
    try {
      const dataUrl = await compressImage(file, { maxSize: 800, quality: 0.6 });
      const { data } = await api.post('/rider-verification/photos', { kind, dataUrl });
      const key = kind === 'rider_photo' ? 'profilePhotoId' : 'bikePhotoId';
      setForm((current) => ({ ...current, [key]: data.photo._id }));
      setNotice(kind === 'rider_photo' ? 'Rider photo uploaded.' : 'Bike photo uploaded.');
    } catch (err) {
      setError(errorMessage(err, 'Could not upload that photo.'));
    } finally {
      setBusy('');
    }
  };

  const toggleFeature = (feature) => {
    setForm((current) => ({
      ...current,
      bikeFeatures: current.bikeFeatures.includes(feature)
        ? current.bikeFeatures.filter((item) => item !== feature)
        : [...current.bikeFeatures, feature],
    }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy('submit');
    setError('');
    setNotice('');
    try {
      const { data } = await api.put('/rider-verification/me', form);
      setStatus(data.verification.status);
      setForm((current) => ({ ...current, idNumber: '' }));
      setNotice('Verification submitted. You will be able to receive jobs after an admin approves your details.');
      await refresh();
    } catch (err) {
      setError(errorMessage(err, 'Could not submit your verification.'));
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return <div className="card p-6 text-sm text-slate-500">Loading verification details…</div>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Rider account"
        title="Rider verification"
        description="Submit your ID number, bike registration and photos for a private admin review. ID details are not shown to clients."
        action={<Link to="/rider" className="btn-ghost">Back to dashboard</Link>}
      />

      {status === 'pending' && (
        <Notice tone="info">Your details are waiting for verification. Job browsing and bidding stay locked until approval.</Notice>
      )}
      {status === 'verified' && (
        <Notice tone="success">Your rider account is verified. Clients can see your name, rider photo, plate and bike features.</Notice>
      )}
      {status === 'rejected' && (
        <Notice tone="warning">
          Your application needs an update{rejectionReason ? `: ${rejectionReason}` : '.'} Correct the details below and submit again.
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {status === 'verified' ? (
        <div className="card space-y-4 p-6">
          <h2 className="text-base font-bold text-slate-900">Verified rider profile</h2>
          <div className="flex flex-wrap gap-4">
            {user?.riderVerification?.profilePhoto && (
              <div className="w-32">
                <DeliveryPhoto
                  id={user.riderVerification.profilePhoto}
                  alt="Your verified rider photo"
                  className="h-32 w-32 rounded-full"
                />
              </div>
            )}
            <div className="text-sm text-slate-700">
              <p><strong>Name:</strong> {user.name}</p>
              <p><strong>Bike plate:</strong> {user.riderVerification.vehicleRegistration || 'Not applicable'}</p>
              <p><strong>Bike:</strong> {user.riderVerification.bikeDetails || '—'}</p>
              <p><strong>Features:</strong> {user.riderVerification.bikeFeatures.join(', ') || '—'}</p>
            </div>
          </div>
          <p className="text-xs text-slate-500">To change verified identity details, contact support so your account can be reviewed again.</p>
        </div>
      ) : (
        <form onSubmit={submit} className="card space-y-5 p-6">
          <div>
            <h2 className="text-base font-bold text-slate-900">Identity and bike</h2>
            <p className="mt-1 text-xs text-slate-500">
              Your national ID number is private and is only accessible to authorized admins. Do not upload a photo of your ID.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label>
              <span className="label">Full name</span>
              <input value={user.name} className="input bg-slate-50" readOnly />
            </label>
            <label>
              <span className="label">Phone number</span>
              <input value={user.phone || ''} className="input bg-slate-50" readOnly />
            </label>
            <label>
              <span className="label" htmlFor="national-id">National ID number</span>
              <input
                id="national-id"
                value={form.idNumber}
                onChange={(event) => setForm((current) => ({ ...current, idNumber: event.target.value }))}
                className="input"
                autoComplete="off"
                maxLength={60}
                required
              />
            </label>
            {vehicleManaged ? (
              <label>
                <span className="label">Fleet-assigned bike plate</span>
                <input value={form.vehicleRegistration} className="input bg-slate-50" readOnly />
                <span className="mt-1 block text-xs text-slate-500">
                  {form.vehicleRegistration
                    ? 'Your fleet manager controls this bike.'
                    : 'Ask your fleet manager to assign an active bike with a registration.'}
                </span>
              </label>
            ) : user.vehicleType !== 'bicycle' && (
              <label>
                <span className="label" htmlFor="vehicle-registration">Bike number plate</span>
                <input
                  id="vehicle-registration"
                  value={form.vehicleRegistration}
                  onChange={(event) => setForm((current) => ({ ...current, vehicleRegistration: event.target.value.toUpperCase() }))}
                  className="input"
                  maxLength={30}
                  required
                />
              </label>
            )}
            <label className="sm:col-span-2">
              <span className="label" htmlFor="bike-details">Bike make/model or identifying details (optional)</span>
              <input
                id="bike-details"
                value={form.bikeDetails}
                onChange={(event) => setForm((current) => ({ ...current, bikeDetails: event.target.value }))}
                className="input"
                maxLength={120}
                placeholder="e.g. red Honda, rear carrier"
              />
            </label>
          </div>

          <fieldset>
            <legend className="label">Bike features</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {FEATURES.map(([id, label]) => (
                <label key={id} className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.bikeFeatures.includes(id)}
                    onChange={() => toggleFeature(id)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="rounded-xl border border-slate-200 p-4">
              <span className="label">Photo of you with your face visible (required)</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="user"
                onChange={(event) => uploadPhoto(event, 'rider_photo')}
                className="mt-2 block w-full text-sm"
              />
              {busy === 'rider_photo' && <span className="mt-2 block text-xs text-slate-500">Uploading…</span>}
              {form.profilePhotoId && <DeliveryPhoto id={form.profilePhotoId} alt="Rider verification preview" />}
            </label>
            <label className="rounded-xl border border-slate-200 p-4">
              <span className="label">Bike photo (optional)</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={(event) => uploadPhoto(event, 'bike_photo')}
                className="mt-2 block w-full text-sm"
              />
              {busy === 'bike_photo' && <span className="mt-2 block text-xs text-slate-500">Uploading…</span>}
              {form.bikePhotoId && <DeliveryPhoto id={form.bikePhotoId} alt="Bike verification preview" />}
            </label>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={Boolean(busy)} className="btn-primary">
              {busy === 'submit' ? 'Submitting…' : status === 'pending' ? 'Resubmit for review' : 'Submit for verification'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
