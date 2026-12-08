const assert = require('node:assert/strict');
const { test } = require('node:test');
const geo = require('./geo');

const restoreEnvironment = (t) => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.GEOAPIFY_API_KEY;
  t.after(() => {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.GEOAPIFY_API_KEY;
    else process.env.GEOAPIFY_API_KEY = originalApiKey;
  });
};

test('uses Geoapify autocomplete and normalizes selected coordinates', async (t) => {
  restoreEnvironment(t);
  process.env.GEOAPIFY_API_KEY = 'test-key';
  global.fetch = async (url) => {
    const parsedUrl = new URL(url);
    assert.equal(parsedUrl.pathname, '/v1/geocode/autocomplete');
    assert.equal(parsedUrl.searchParams.get('text'), 'Harare test autocomplete');
    assert.equal(parsedUrl.searchParams.get('filter'), 'countrycode:zw');
    assert.equal(parsedUrl.searchParams.get('apiKey'), 'test-key');
    return {
      ok: true,
      json: async () => ({
        features: [
          {
            properties: { formatted: '123 Example Road, Harare', lat: -17.8, lon: 31.05 },
            geometry: { coordinates: [31.05, -17.8] },
          },
        ],
      }),
    };
  };

  const results = await geo.search('Harare test autocomplete', { country: 'zw' });
  assert.deepEqual(results, [{ label: '123 Example Road, Harare', lat: -17.8, lng: 31.05 }]);
});

test('uses Geoapify reverse geocoding when configured', async (t) => {
  restoreEnvironment(t);
  process.env.GEOAPIFY_API_KEY = 'test-key';
  global.fetch = async (url) => {
    const parsedUrl = new URL(url);
    assert.equal(parsedUrl.pathname, '/v1/geocode/reverse');
    assert.equal(parsedUrl.searchParams.get('lat'), '-17.8');
    assert.equal(parsedUrl.searchParams.get('lon'), '31.05');
    return {
      ok: true,
      json: async () => ({
        features: [{ properties: { formatted: '123 Example Road, Harare' } }],
      }),
    };
  };

  assert.equal(await geo.reverse(-17.8, 31.05), '123 Example Road, Harare');
});

test('keeps Nominatim as the no-key geocoding fallback', async (t) => {
  restoreEnvironment(t);
  delete process.env.GEOAPIFY_API_KEY;
  global.fetch = async (url) => {
    assert.match(url, /^https:\/\/nominatim\.openstreetmap\.org\/search\?/);
    return {
      ok: true,
      json: async () => [{ display_name: 'Harare, Zimbabwe', lat: '-17.8', lon: '31.05' }],
    };
  };

  const results = await geo.search('Harare test nominatim fallback', { country: 'zw' });
  assert.deepEqual(results, [{ label: 'Harare, Zimbabwe', lat: -17.8, lng: 31.05 }]);
});

test('searches nearby Zimbabwe places through the free OpenStreetMap Overpass service', async (t) => {
  restoreEnvironment(t);
  delete process.env.GEOAPIFY_API_KEY;
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://overpass-api.de/api/interpreter');
    assert.equal(options.method, 'POST');
    const body = new URLSearchParams(options.body);
    assert.match(body.get('data'), /around:12000,-17\.8,31\.05/);
    assert.match(body.get('data'), /"amenity"~/);
    assert.match(body.get('data'), /out center 50;/);
    return {
      ok: true,
      json: async () => ({
        elements: [
          {
            type: 'node',
            id: 123,
            lat: -17.81,
            lon: 31.06,
            tags: { name: 'Cafe Example', amenity: 'cafe', 'addr:suburb': 'Avondale' },
          },
          {
            type: 'way',
            id: 456,
            center: { lat: -17.82, lon: 31.07 },
            tags: { name: 'Other Restaurant', amenity: 'restaurant' },
          },
        ],
      }),
    };
  };

  const results = await geo.nearbyPlaces({
    lat: -17.8,
    lng: 31.05,
    query: 'cafe',
    type: 'restaurants',
  });
  assert.deepEqual(results, [
    {
      id: 'osm:node:123',
      name: 'Cafe Example',
      address: 'Avondale',
      lat: -17.81,
      lng: 31.06,
    },
  ]);
});

test('supports broad place searches without accepting a custom Overpass query', async (t) => {
  restoreEnvironment(t);
  delete process.env.GEOAPIFY_API_KEY;
  global.fetch = async (_url, options) => {
    const body = new URLSearchParams(options.body).get('data');
    assert.match(body, /"shop"~/);
    assert.doesNotMatch(body, /Mall.*\|\|/);
    return { ok: true, json: async () => ({ elements: [] }) };
  };

  assert.deepEqual(
    await geo.nearbyPlaces({ lat: -17.8, lng: 31.05, query: 'Mall||', type: 'places' }),
    []
  );
});
