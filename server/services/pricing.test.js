const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateFare, DEFAULT_PRICING, validatePricing } = require('./pricing');

test('calculates the configured distance bands at their inclusive upper edges', () => {
  assert.equal(calculateFare(0, 'standard').startingFare, 3);
  assert.equal(calculateFare(3, 'standard').startingFare, 3);
  assert.equal(calculateFare(3.1, 'standard').startingFare, 4);
  assert.equal(calculateFare(5, 'standard').startingFare, 4);
  assert.equal(calculateFare(10, 'standard').startingFare, 5);
  assert.equal(calculateFare(30, 'standard').startingFare, 15);
});

test('adds urgency surcharges to the distance fare and extends past 30 km', () => {
  assert.equal(calculateFare(10, 'urgent').startingFare, 6.25);
  assert.equal(calculateFare(10, 'express').startingFare, 7.5);
  assert.equal(calculateFare(30.1, 'standard').startingFare, 16);
  assert.equal(calculateFare(32, 'standard').startingFare, 17);
});

test('rejects invalid admin fare bands and surcharges', () => {
  assert.throws(() => validatePricing({ ...DEFAULT_PRICING, fareBands: [] }), { code: 'BAD_PRICING' });
  assert.throws(
    () =>
      validatePricing({
        ...DEFAULT_PRICING,
        urgencySurcharges: { ...DEFAULT_PRICING.urgencySurcharges, express: 501 },
      }),
    { code: 'BAD_PRICING' }
  );
});
