const assert = require('node:assert/strict');
const { test } = require('node:test');
const routing = require('./routing');

const osrmResponse = () => ({
  routes: [
    {
      distance: 1200,
      duration: 300,
      geometry: { coordinates: [[31, -17], [31.1, -17.1]] },
      legs: [
        {
          steps: [
            { distance: 100, duration: 30, name: 'Main Road', maneuver: { type: 'depart' } },
            {
              distance: 500,
              duration: 100,
              name: 'Second Street',
              maneuver: { type: 'turn', modifier: 'right' },
            },
          ],
        },
      ],
    },
  ],
});

const restoreEnvironment = (t) => {
  const originalFetch = global.fetch;
  const originalApiKey = process.env.ORS_API_KEY;
  t.after(() => {
    global.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.ORS_API_KEY;
    else process.env.ORS_API_KEY = originalApiKey;
  });
};

test('uses ORS cycling geometry and instructions when configured', async (t) => {
  restoreEnvironment(t);
  process.env.ORS_API_KEY = 'test-key';
  global.fetch = async (url, options) => {
    assert.equal(url, 'https://api.openrouteservice.org/v2/directions/cycling-regular/geojson');
    assert.equal(options.headers.Authorization, 'test-key');
    assert.deepEqual(JSON.parse(options.body), {
      coordinates: [[31, -17], [31.1, -17.1]],
      instructions: true,
    });
    return {
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [[31, -17], [31.1, -17.1]] },
            properties: {
              summary: { distance: 2345, duration: 456 },
              segments: [{ steps: [{ instruction: 'Turn left', distance: 345, duration: 67 }] }],
            },
          },
        ],
      }),
    };
  };

  const result = await routing.navigationRoute([31, -17], [31.1, -17.1]);
  assert.equal(result.source, 'ors');
  assert.equal(result.distanceKm, 2.3);
  assert.deepEqual(result.coordinates, [[31, -17], [31.1, -17.1]]);
  assert.deepEqual(result.steps, [{ instruction: 'Turn left', distanceMeters: 345, durationSeconds: 67 }]);
});

test('returns OSRM road geometry and turn instructions without an ORS key', async (t) => {
  restoreEnvironment(t);
  delete process.env.ORS_API_KEY;
  global.fetch = async (url) => {
    const parsedUrl = new URL(url);
    assert.match(parsedUrl.pathname, /\/route\/v1\/driving\//);
    assert.equal(parsedUrl.searchParams.get('steps'), 'true');
    return { ok: true, json: async () => osrmResponse() };
  };

  const result = await routing.navigationRoute([31, -17], [31.1, -17.1]);
  assert.equal(result.source, 'osrm');
  assert.deepEqual(
    result.steps.map((step) => step.instruction),
    ['Start on Main Road', 'Turn right onto Second Street']
  );
});

test('falls back to OSRM if ORS fails', async (t) => {
  restoreEnvironment(t);
  process.env.ORS_API_KEY = 'test-key';
  const originalWarn = console.warn;
  t.after(() => {
    console.warn = originalWarn;
  });
  console.warn = () => {};
  let calls = 0;
  global.fetch = async (url) => {
    calls += 1;
    if (String(url).includes('openrouteservice')) return { ok: false, status: 503 };
    return { ok: true, json: async () => osrmResponse() };
  };

  const result = await routing.navigationRoute([31, -17], [31.1, -17.1]);
  assert.equal(calls, 2);
  assert.equal(result.source, 'osrm');
  assert.equal(result.steps[1].instruction, 'Turn right onto Second Street');
});

test('returns a straight-line estimate if route providers are unavailable', async (t) => {
  restoreEnvironment(t);
  delete process.env.ORS_API_KEY;
  global.fetch = async () => {
    throw new Error('offline');
  };

  const result = await routing.navigationRoute([31, -17], [31.1, -17.1]);
  assert.equal(result.source, 'estimate');
  assert.ok(result.distanceKm > 0);
  assert.deepEqual(result.coordinates, []);
  assert.deepEqual(result.steps, []);
});
