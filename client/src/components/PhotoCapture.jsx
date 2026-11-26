import { useRef, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { compressImage } from '../lib/image';
import { Notice } from './ui';

export default function PhotoCapture({ deliveryId, kind, label, disabled, onUploaded }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const choose = () => {
    setError('');
    inputRef.current?.click();
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusy(true);
    setError('');
    try {
      const dataUrl = await compressImage(file);
      const { data } = await api.post(`/deliveries/${deliveryId}/photos`, { kind, dataUrl });
      onUploaded?.(data);
    } catch (err) {
      setError(errorMessage(err, 'Could not upload that photo.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={upload}
        className="hidden"
      />
      <button type="button" onClick={choose} disabled={busy || disabled} className="btn-ghost w-full">
        {busy ? 'Uploading photo…' : label}
      </button>
      {error && (
        <div className="mt-2">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </div>
  );
}
