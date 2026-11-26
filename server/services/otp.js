const crypto = require('crypto');

/**
 * The handover code is derived from the delivery id and a server secret, so it
 * never has to be stored in plaintext: the client can re-read it and the rider's
 * entry can be checked by recomputing it.
 */
const otpFor = (deliveryId) => {
  const secret = process.env.OTP_SECRET || process.env.JWT_SECRET || 'bike-courier-dev-otp';
  const digest = crypto.createHmac('sha256', secret).update(String(deliveryId)).digest();
  const value = (digest.readUInt32BE(0) % 9000) + 1000;
  return String(value);
};

const verify = (deliveryId, code) => {
  const expected = Buffer.from(otpFor(deliveryId));
  const given = Buffer.from(String(code || '').trim());
  if (expected.length !== given.length) return false;
  return crypto.timingSafeEqual(expected, given);
};

module.exports = { otpFor, verify };
