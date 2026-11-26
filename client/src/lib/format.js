export const money = (value, currency = 'USD') => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value));
};

export const date = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

export const dateTime = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const initials = (name = '') =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

export const km = (value) =>
  value === null || value === undefined ? '—' : `${Number(value).toFixed(1)} km`;

export const duration = (minutes) => {
  if (minutes === null || minutes === undefined) return '—';
  const value = Math.max(1, Math.round(Number(minutes)));
  if (value < 60) return `${value} min`;
  const hours = Math.floor(value / 60);
  return `${hours}h ${value % 60}m`;
};

export const VEHICLES = {
  motorcycle: 'Motorbike',
  scooter: 'Scooter',
  bicycle: 'Bicycle',
  bike: 'Motorbike',
};

export const CATEGORIES = {
  document: 'Document',
  small_parcel: 'Small parcel',
  food: 'Food',
  medicine: 'Medicine',
  fragile: 'Fragile',
  electronics: 'Electronics',
};

export const CATEGORY_OPTIONS = [
  { id: 'document', label: 'Document', hint: 'Envelopes, contracts' },
  { id: 'small_parcel', label: 'Small parcel', hint: 'Boxes and bags' },
  { id: 'food', label: 'Food', hint: 'Needs an insulated box' },
  { id: 'medicine', label: 'Medicine', hint: 'Pharmacy runs' },
  { id: 'fragile', label: 'Fragile', hint: 'Handle with care' },
  { id: 'electronics', label: 'Electronics', hint: 'Phones, laptops' },
];

export const statusLabel = {
  bidding: 'Taking bids',
  assigned: 'Assigned',
  picked_up: 'Picked up',
  in_transit: 'On the way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const statusTone = {
  bidding: 'emerald',
  assigned: 'indigo',
  picked_up: 'amber',
  in_transit: 'amber',
  delivered: 'slate',
  cancelled: 'rose',
};

export const bidStatusLabel = {
  pending: 'Pending',
  accepted: 'Accepted',
  rejected: 'Lost',
  withdrawn: 'Withdrawn',
};

/** "34 min left" / "Ended" for a bidding deadline. */
export const timeLeft = (value) => {
  if (!value) return '—';
  const ms = new Date(value).getTime() - Date.now();
  if (ms <= 0) return 'Ended';
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m left`;
};

export const relativeTime = (value) => {
  if (!value) return '';
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  return date(value);
};

/** Riders and clients each get their own home URL space. */
export const homeFor = (role) => {
  if (role === 'rider') return '/rider';
  if (role === 'client') return '/client';
  return '/dashboard';
};
