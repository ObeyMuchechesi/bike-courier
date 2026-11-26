const geo = require('./geo');

const OSRM = process.env.OSRM_URL || 'https://router.project-osrm.org';
const cache = new Map();
const TTL_MS = 10 * 60 * 1000;

const BIKE_KMH = 22;
const HANDOVER_MINUTES = 6;

const cacheKey = (from, to) =>
  `${Number(from[0]).toFixed(4)},${Number(from[1]).toFixed(4)}:${Number(to[0]).toFixed(4)},${Number(to[1]).toFixed(4)}`;

/** Fallback when the routing service is slow or unreachable. */
const estimate = (from, to) => {
  const straight = geo.haversineKm(from, to);
  if (straight == null) return null;
  const km = Math.round(straight * 1.3 * 10) / 10;
  return { distanceKm: km, minutes: Math.max(5, Math.round((km / BIKE_KMH) * 60 + HANDOVER_MINUTES)) };
};

/**
 * Road distance and ride time for a bike. OSRM's public demo server needs no key;
 * if it errors or times out we scale the straight-line distance instead so posting
 * a delivery never fails because a third party is down.
 */
const route = async (from, to) => {
  const fallback = estimate(from, to);
  if (!fallback) return { distanceKm: null, minutes: null, source: 'none' };

  const key = cacheKey(from, to);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  try {
    const url = `${OSRM}/route/v1/driving/${from[0]},${from[1]};${to[0]},${to[1]}?overview=false`;
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error(`Routing returned HTTP ${response.status}`);
    const body = await response.json();
    const leg = body?.routes?.[0];
    if (!leg?.distance) throw new Error('Routing returned no route');
    const km = Math.round((leg.distance / 1000) * 10) / 10;
    const minutes = Math.max(5, Math.round(leg.duration / 60) + HANDOVER_MINUTES);
    const value = { distanceKm: km, minutes, source: 'osrm' };
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    return value;
  } catch {
    return { ...fallback, source: 'estimate' };
  }
};

module.exports = { route };
