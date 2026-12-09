const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');

const originalAllowedIps = process.env.PAYNOW_ALLOWED_IPS;
const requirePaynowIp = require('../middleware/paynowIp');

afterEach(() => {
  if (originalAllowedIps === undefined) delete process.env.PAYNOW_ALLOWED_IPS;
  else process.env.PAYNOW_ALLOWED_IPS = originalAllowedIps;
});

const runMiddleware = (ip) => {
  let nextCalled = false;
  let response;
  const res = {
    status(code) {
      response = { status: code };
      return this;
    },
    type(contentType) {
      response.contentType = contentType;
      return this;
    },
    send(body) {
      response.body = body;
      return this;
    },
  };

  requirePaynowIp({ ip }, res, () => {
    nextCalled = true;
  });
  return { nextCalled, response };
};

test('allows both the existing and added PayNow callback IPs by default', () => {
  delete process.env.PAYNOW_ALLOWED_IPS;

  assert.equal(runMiddleware('196.44.182.165').nextCalled, true);
  assert.equal(runMiddleware('196.43.102.11').nextCalled, true);
});

test('rejects callback IPs outside the configured allowlist', () => {
  process.env.PAYNOW_ALLOWED_IPS = '196.44.182.165,196.43.102.11';

  const result = runMiddleware('203.0.113.1');
  assert.equal(result.nextCalled, false);
  assert.deepEqual(result.response, {
    status: 403,
    contentType: 'text/plain',
    body: 'IP_NOT_ALLOWED',
  });
});
