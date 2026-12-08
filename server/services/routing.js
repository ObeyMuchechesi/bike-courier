const geo = require('./geo');

const OSRM = process.env.OSRM_URL || 'https://router.project-osrm.org';
const ORS_URL = 'https://api.openrouteservice.org/v2/directions/cycling-regular/geojson';
const cache = new Map();
const TTL_MS = 10 * 60 * 1000;

const BIKE_KMH = 22;
const HANDOVER_MINUTES = 6;

const cacheKey = (from, to) =>
  `${Number(from[0]).toFixed(4)},${Number(from[1]).toFixed(4)}:${Number(to[0]).toFixed(4)},${Number(to[1]).toFixed(4)}`;

const requestRoute = async (from, to, options, timeoutMs = 4000) => {
  const url = `${OSRM}/route/v1/driving/${from[0]},${from[1]};${to[0]},${to[1]}?${options}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`Routing returned HTTP ${response.status}`);
  const body = await response.json();
  const route = body?.routes?.[0];
  if (!route) throw new Error('Routing returned no route');
  return route;
};

const osrmInstruction = (step) => {
  const { type, modifier, exit } = step.maneuver || {};
  const road = String(step.name || '').trim();
  if (type === 'depart') return road ? `Start on ${road}` : 'Start riding';
  if (type === 'arrive') return 'Arrive at your destination';
  if (type === 'roundabout' || type === 'rotary') {
    const roundaboutExit = Number.isFinite(exit) ? ` exit ${exit}` : '';
    return `Take the roundabout${roundaboutExit}${road ? ` onto ${road}` : ''}`;
  }

  const actions = {
    turn: 'Turn',
    merge: 'Merge',
    'end of road': 'At the end of the road, turn',
    fork: 'At the fork, keep',
    'on ramp': 'Take the ramp',
    off_ramp: 'Take the exit ramp',
    continue: 'Continue',
    'new name': 'Continue',
    notification: 'Continue',
  };
  const action = actions[type] || 'Continue';
  const direction = modifier ? ` ${modifier}` : '';
  const preposition = type === 'continue' || type === 'new name' || type === 'notification' ? 'on' : 'onto';
  return `${action}${direction}${road ? ` ${preposition} ${road}` : ''}`;
};

const requestOsrmNavigation = async (from, to) => {
  const route = await requestRoute(from, to, 'overview=full&geometries=geojson&steps=true', 5000);
  const coordinates = route.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    throw new Error('Routing returned no route geometry');
  }
  const steps = (route.legs || [])
    .flatMap((leg) => leg.steps || [])
    .map((step) => ({
      instruction: osrmInstruction(step),
      distanceMeters: step.distance,
      durationSeconds: step.duration,
    }))
    .filter((step) => step.instruction);
  return { distance: route.distance, duration: route.duration, coordinates, steps };
};

const requestOrsNavigation = async (from, to, apiKey) => {
  const response = await fetch(ORS_URL, {
    method: 'POST',
    headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ coordinates: [from, to], instructions: true }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`OpenRouteService returned HTTP ${response.status}`);
  const body = await response.json();
  const feature = body?.features?.[0];
  const summary = feature?.properties?.summary;
  const coordinates = feature?.geometry?.coordinates;
  if (
    !Number.isFinite(summary?.distance) ||
    !Number.isFinite(summary?.duration) ||
    !Array.isArray(coordinates) ||
    coordinates.length < 2
  ) {
    throw new Error('OpenRouteService returned no usable cycling route');
  }
  const steps = (feature.properties.segments || [])
    .flatMap((segment) => segment.steps || [])
    .map((step) => ({
      instruction: String(step.instruction || '').trim(),
      distanceMeters: step.distance,
      durationSeconds: step.duration,
    }))
    .filter((step) => step.instruction);
  return { distance: summary.distance, duration: summary.duration, coordinates, steps };
};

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
    const leg = await requestRoute(from, to, 'overview=false');
    if (!leg.distance) throw new Error('Routing returned no route');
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

const navigationRoute = async (from, to) => {
  const fallback = estimate(from, to);
  if (!fallback) {
    return { distanceKm: null, minutes: null, coordinates: [], steps: [], source: 'none' };
  }

  const apiKey = process.env.ORS_API_KEY?.trim();
  if (apiKey) {
    try {
      const route = await requestOrsNavigation(from, to, apiKey);
      return {
        distanceKm: Math.round((route.distance / 1000) * 10) / 10,
        minutes: Math.max(1, Math.round(route.duration / 60)),
        coordinates: route.coordinates,
        steps: route.steps,
        source: 'ors',
      };
    } catch (error) {
      console.warn('OpenRouteService cycling route failed; falling back to OSRM:', error.message);
    }
  }

  try {
    const route = await requestOsrmNavigation(from, to);
    return {
      distanceKm: Math.round((route.distance / 1000) * 10) / 10,
      minutes: Math.max(1, Math.round(route.duration / 60)),
      coordinates: route.coordinates,
      steps: route.steps,
      source: 'osrm',
    };
  } catch (error) {
    if (apiKey) console.warn('OSRM route fallback failed:', error.message);
    return { ...fallback, coordinates: [], steps: [], source: 'estimate' };
  }
};

module.exports = { route, navigationRoute };
