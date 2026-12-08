import { useEffect, useState } from 'react';
import { api } from '../api/client';

export default function DeliveryPhoto({ id, alt = 'Delivery proof photo', className = 'h-24 w-full' }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!id) return undefined;
    let objectUrl = null;
    let cancelled = false;

    api
      .get(`/media/${id}`, { responseType: 'blob' })
      .then(({ data }) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(data);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  if (failed) {
    return <div className={`grid place-items-center rounded-lg bg-slate-100 text-xs text-slate-500 ${className}`}>Photo unavailable</div>;
  }
  if (!url) {
    return <div className={`animate-pulse rounded-lg bg-slate-100 ${className}`} />;
  }
  return <img src={url} alt={alt} className={`rounded-lg object-cover ring-1 ring-slate-200 ${className}`} />;
}
