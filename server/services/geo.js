const NOMINATIM = 'https://nominatim.openstreetmap.org';
const GEOAPIFY = 'https://api.geoapify.com/v1/geocode';
const GEOAPIFY_PLACES = 'https://api.geoapify.com/v2/places';
const OVERPASS = process.env.OVERPASS_API_URL || 'https://overpass-api.de/api/interpreter';
const FOOD_CATEGORIES = 'catering.restaurant,catering.fast_food,catering.cafe,catering.food_court';
const cache = new Map();
const TTL_MS = 10 * 60 * 1000;
const PLACE_CACHE_TTL_MS = 60 * 1000;

const PLACE_FILTERS = {
  restaurants: [['amenity', 'restaurant|fast_food|cafe|food_court|ice_cream']],
  pharmacies: [['amenity', 'pharmacy']],
  shops: [['shop', 'supermarket|convenience|mall|bakery|clothes|department_store']],
  places: [
    ['amenity', 'restaurant|fast_food|cafe|food_court|pharmacy|fuel|bank|hospital|clinic'],
    ['shop', 'supermarket|convenience|mall|bakery|clothes|department_store'],
    ['tourism', 'hotel|attraction|museum|viewpoint'],
    ['leisure', 'park|sports_centre|fitness_centre'],
  ],
};

const geoapifyKey = () => process.env.GEOAPIFY_API_KEY?.trim();

const headers = () => ({
  'User-Agent': process.env.NOMINATIM_USER_AGENT || 'BikeCourier/1.0 (delivery marketplace)',
  Accept: 'application/json',
});

const cached = async (key, loader, ttlMs = TTL_MS) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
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

const postJson = async (url, body) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ data: body }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`OpenStreetMap place search returned HTTP ${response.status}`);
  return response.json();
};

const search = async (query, { limit = 5, country = 'zw', near } = {}) => {
  const q = String(query || '').trim();
  if (q.length < 3) return [];

  const latitude = Number(near?.lat);
  const longitude = Number(near?.lng);
  const hasBias =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  const biasKey = hasBias ? `${latitude.toFixed(2)}:${longitude.toFixed(2)}` : '';
  const apiKey = geoapifyKey();
  return cached(`s:${apiKey ? 'geoapify' : 'nominatim'}:${country}:${limit}:${biasKey}:${q}`, async () => {
    if (apiKey) {
      const params = new URLSearchParams({
        text: q,
        filter: `countrycode:${country}`,
        limit: String(limit),
        apiKey,
      });
      if (hasBias) params.set('bias', `proximity:${longitude},${latitude}`);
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
    if (hasBias) {
      params.set(
        'viewbox',
        `${longitude - 0.3},${latitude + 0.3},${longitude + 0.3},${latitude - 0.3}`
      );
    }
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

const nearbyPlaces = async ({ lat, lng, query = '', type = 'restaurants', limit = 10, radiusMeters = 12000 }) => {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    throw Object.assign(new Error('Choose a valid location to search for nearby outlets.'), {
      status: 400,
      code: 'BAD_COORDINATES',
    });
  }

  const placeType = PLACE_FILTERS[type] ? type : 'restaurants';
  const term = String(query || '').trim().slice(0, 80);
  const maxResults = Math.max(1, Math.min(30, Number(limit) || 10));
  const radius = Math.max(500, Math.min(20000, Number(radiusMeters) || 12000));
  const cacheKey = `places:${placeType}:${latitude.toFixed(3)}:${longitude.toFixed(3)}:${term.toLowerCase()}:${maxResults}:${radius}`;

  return cached(cacheKey, async () => {
    const selectors = PLACE_FILTERS[placeType].flatMap(([key, values]) =>
      ['node', 'way', 'relation'].map(
        (element) => `${element}["${key}"~"^(${values})$"](around:${radius},${latitude},${longitude});`
      )
    );
    const queryBody = `[out:json][timeout:12];(${selectors.join('')});out center ${Math.min(maxResults * 5, 100)};`;

    try {
      const body = await postJson(OVERPASS, queryBody);
      const results = (Array.isArray(body?.elements) ? body.elements : [])
        .map((element) => {
          const tags = element.tags || {};
          const name = String(tags.name || tags.brand || tags.operator || '').trim();
          const resultLat = Number(element.lat ?? element.center?.lat);
          const resultLng = Number(element.lon ?? element.center?.lon);
          if (!name || !Number.isFinite(resultLat) || !Number.isFinite(resultLng)) return null;
          const address = [
            tags['addr:housenumber'],
            tags['addr:street'],
            tags['addr:suburb'],
            tags['addr:city'],
          ]
            .filter(Boolean)
            .join(', ');
          return {
            id: `osm:${element.type}:${element.id}`,
            name,
            address,
            lat: resultLat,
            lng: resultLng,
          };
        })
        .filter(Boolean);
      const normalizedTerm = term.toLowerCase();
      return results
        .filter((place) =>
          !normalizedTerm || `${place.name} ${place.address}`.toLowerCase().includes(normalizedTerm)
        )
        .slice(0, maxResults);
    } catch (error) {
      const apiKey = geoapifyKey();
      if (!apiKey) {
        throw Object.assign(
          new Error('Free nearby-place search is temporarily unavailable. Try again or enter the place manually.'),
          { status: 503, code: 'PLACE_SEARCH_UNAVAILABLE', cause: error }
        );
      }

      console.warn('OpenStreetMap place search failed; trying the configured place provider:', error.message);
      const categories = placeType === 'restaurants' ? FOOD_CATEGORIES : 'commercial,service,healthcare,entertainment';
      const params = new URLSearchParams({
        categories,
        filter: `circle:${longitude},${latitude},${radius}`,
        bias: `proximity:${longitude},${latitude}`,
        limit: String(maxResults),
        lang: 'en',
        apiKey,
      });
      if (term) params.set('name', term);
      const body = await getJson(`${GEOAPIFY_PLACES}?${params}`);
      return (Array.isArray(body?.features) ? body.features : [])
        .map((feature) => {
          const properties = feature?.properties || {};
          const coordinates = feature?.geometry?.coordinates || [];
          const name = String(properties.name || properties.address_line1 || '').trim();
          const address = String(
            properties.formatted ||
              [properties.address_line1, properties.address_line2].filter(Boolean).join(', ')
          ).trim();
          const resultLat = Number(properties.lat ?? coordinates[1]);
          const resultLng = Number(properties.lon ?? coordinates[0]);
          return name && Number.isFinite(resultLat) && Number.isFinite(resultLng)
            ? {
                id: String(properties.place_id || `${resultLat}:${resultLng}`),
                name,
                address,
                lat: resultLat,
                lng: resultLng,
              }
            : null;
        })
        .filter(Boolean);
    }
  }, PLACE_CACHE_TTL_MS);
};

const foodOutlets = (options) => nearbyPlaces({ ...options, type: 'restaurants' });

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

module.exports = { search, reverse, foodOutlets, nearbyPlaces, haversineKm };
