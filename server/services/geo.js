const NOMINATIM = 'https://nominatim.openstreetmap.org';
const GEOAPIFY = 'https://api.geoapify.com/v1/geocode';
const cache = new Map();
const TTL_MS = 10 * 60 * 1000;

const geoapifyKey = () => process.env.GEOAPIFY_API_KEY?.trim();

const headers = () => ({
  'User-Agent': process.env.NOMINATIM_USER_AGENT || 'BikeCourier/1.0 (delivery marketplace)',
  Accept: 'application/json',
});

const cached = async (key, loader) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = await loader();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return value;
};

const getJson = async (url) => {
  const response = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Geocoder returned HTTP ${response.status}`);
  return response.json();
};

const search = async (query, { limit = 5, country = 'zw' } = {}) => {
  const q = String(query || '').trim();
  if (q.length < 3) return [];

  const apiKey = geoapifyKey();
  return cached(`s:${apiKey ? 'geoapify' : 'nominatim'}:${country}:${limit}:${q}`, async () => {
    if (apiKey) {
      const params = new URLSearchParams({
        text: q,
        filter: `countrycode:${country}`,
        limit: String(limit),
        apiKey,
      });
      const body = await getJson(`${GEOAPIFY}/autocomplete?${params}`);
      return (Array.isArray(body?.features) ? body.features : [])
        .map((feature) => {
          const properties = feature?.properties || {};
          const coordinates = feature?.geometry?.coordinates || [];
          const label =
            properties.formatted ||
            [properties.address_line1, properties.address_line2].filter(Boolean).join(', ') ||
            properties.name;
          const lat = Number(properties.lat ?? coordinates[1]);
          const lng = Number(properties.lon ?? coordinates[0]);
          return label && Number.isFinite(lat) && Number.isFinite(lng) ? { label, lat, lng } : null;
        })
        .filter(Boolean);
    }

    const params = new URLSearchParams({
      q,
      format: 'jsonv2',
      addressdetails: '0',
      limit: String(limit),
      countrycodes: country,
    });
    const results = await getJson(`${NOMINATIM}/search?${params}`);
    return (Array.isArray(results) ? results : []).map((item) => ({
      label: item.display_name,
      lat: Number(item.lat),
      lng: Number(item.lon),
    }));
  });
};

const reverse = async (rawLat, rawLng) => {
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw Object.assign(new Error('lat and lng must be numbers'), { status: 400 });
  }
  const apiKey = geoapifyKey();
  if (apiKey) {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
      apiKey,
    });
    return cached(`r:geoapify:${lat.toFixed(4)}:${lng.toFixed(4)}`, async () => {
      const body = await getJson(`${GEOAPIFY}/reverse?${params}`);
      return body?.features?.[0]?.properties?.formatted || '';
    });
  }

  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    format: 'jsonv2',
    addressdetails: '0',
  });
  return cached(`r:${lat.toFixed(4)}:${lng.toFixed(4)}`, async () => {
    const result = await getJson(`${NOMINATIM}/reverse?${params}`);
    return result?.display_name || '';
  });
};

const R_EARTH_KM = 6371;

const toRad = (value) => (Number(value) * Math.PI) / 180;

/** Great-circle distance in km between two [lng, lat] pairs. */
const haversineKm = (a, b) => {
  if (!a || !b || a.length !== 2 || b.length !== 2) return null;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R_EARTH_KM * Math.asin(Math.sqrt(h)) * 10) / 10;
};

module.exports = { search, reverse, haversineKm };
