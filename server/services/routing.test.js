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
  t.after(() => {
    global.fetch = originalFetch;
  });
};

test('uses general OSRM road directions, not the cycling profile, for rider guidance', async (t) => {
  restoreEnvironment(t);
  global.fetch = async (url, options) => {
    const parsedUrl = new URL(url);
    assert.match(parsedUrl.pathname, /\/route\/v1\/driving\//);
    assert.equal(parsedUrl.searchParams.get('steps'), 'true');
    assert.equal(options.method, undefined);
    return { ok: true, json: async () => osrmResponse() };
  };

  const result = await routing.navigationRoute([31, -17], [31.1, -17.1]);
  assert.equal(result.source, 'osrm');
  assert.equal(result.distanceKm, 1.2);
  assert.deepEqual(result.coordinates, [[31, -17], [31.1, -17.1]]);
  assert.deepEqual(
    result.steps.map((step) => step.instruction),
    ['Start on Main Road', 'Turn right onto Second Street']
  );
});

test('returns OSRM road geometry and turn instructions', async (t) => {
  restoreEnvironment(t);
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

test('falls back to a distance estimate if OSRM fails', async (t) => {
  restoreEnvironment(t);
  const originalWarn = console.warn;
  t.after(() => {
    console.warn = originalWarn;
  });
  console.warn = () => {};
  global.fetch = async () => ({ ok: false, status: 503 });

  const result = await routing.navigationRoute([31, -17], [31.1, -17.1]);
  assert.equal(result.source, 'estimate');
  assert.deepEqual(result.steps, []);
});

test('returns a straight-line estimate if route providers are unavailable', async (t) => {
  restoreEnvironment(t);
  global.fetch = async () => {
    throw new Error('offline');
  };

  const result = await routing.navigationRoute([31, -17], [31.1, -17.1]);
  assert.equal(result.source, 'estimate');
  assert.ok(result.distanceKm > 0);
  assert.deepEqual(result.coordinates, []);
  assert.deepEqual(result.steps, []);
});
