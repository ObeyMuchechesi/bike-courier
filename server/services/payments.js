const crypto = require('crypto');
const Payment = require('../models/Payment');
const paynow = require('./paynow');
const wallet = require('./wallet');
const { fees } = require('../config/fees');
const { round2, normalizePhone, validEmail } = require('./money');

const MOBILE_METHODS = { ecocash: 'EcoCash', onemoney: 'OneMoney' };
const MIN_TOPUP = 1;
const MAX_TOPUP = 500;

const newReference = () =>
  `BC${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

const withStatus = (message, status, code) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
};

const publicBase = () => {
  const configured = process.env.PUBLIC_URL || process.env.CLIENT_URL;
  if (configured) return configured.split(',')[0].trim().replace(/\/+$/, '');
  return 'http://localhost:3000';
};

/** Idempotently mark a payment paid and credit the rider's wallet once. */
const activatePayment = async (payment, { paynowReference, note } = {}) => {
  if (!payment) return null;
  if (payment.status === 'paid') return payment;

  payment.status = 'paid';
  payment.paidAt = new Date();
  if (paynowReference) payment.paynowReference = paynowReference;
  if (note) payment.notes = note;
  await payment.save();

  await wallet.credit(payment.user, payment.amount, 'topup', {
    reference: payment.reference,
    description: `Wallet top-up (${payment.method})`,
    provider: 'paynow',
  });

  return payment;
};

const createTopup = async ({ user, amount, method, phone }) => {
  if (!paynow.isConfigured()) {
    throw withStatus(
      'Payments are not configured yet. Wallet top-ups are unavailable — contact support.',
      503,
      'PAYMENTS_NOT_CONFIGURED'
    );
  }

  const value = round2(amount);
  if (!Number.isFinite(value) || value < MIN_TOPUP || value > MAX_TOPUP) {
    throw withStatus(`Top up between $${MIN_TOPUP} and $${MAX_TOPUP}.`, 400, 'BAD_AMOUNT');
  }

  const requested = String(method || 'web').toLowerCase();
  const mobileLabel = MOBILE_METHODS[requested];
  let payerPhone = '';

  if (mobileLabel) {
    payerPhone = normalizePhone(phone);
    if (!/^07\d{8}$/.test(payerPhone)) {
      throw withStatus('Enter a Zimbabwe mobile number, for example 0771234567.', 400, 'BAD_PHONE');
    }
    if (!process.env.PAYNOW_AUTHEMAIL && !validEmail(user?.email)) {
      throw withStatus('Your account needs a valid email for the PayNow receipt.', 400, 'BAD_EMAIL');
    }
  }

  const reference = newReference();
  const payment = await Payment.create({
    reference,
    user: user._id,
    amount: value,
    currency: fees().currency,
    method: mobileLabel ? requested : 'web',
    phone: payerPhone || undefined,
  });

  const common = {
    reference,
    amount: value,
    info: `BikeCourier wallet top-up · ${user.name}`,
    returnUrl: `${publicBase()}/wallet?payment=return&reference=${encodeURIComponent(reference)}`,
    resultUrl: `${publicBase()}/api/paynow/result`,
  };

  const result = mobileLabel
    ? await paynow.initiateMobile({
        ...common,
        email: user.email,
        phone: payerPhone,
        method: requested,
      })
    : await paynow.initiateTransaction(common);

  if (!result.ok) {
    payment.status = 'failed';
    payment.notes = result.error;
    await payment.save();
    throw withStatus(result.error || 'PayNow could not start the payment.', 502, 'PAYNOW_ERROR');
  }

  payment.pollUrl = result.pollUrl;
  payment.browserUrl = result.browserUrl;
  if (mobileLabel) {
    payment.instructions =
      result.instructions ||
      `Approve the ${mobileLabel} prompt on ${payerPhone} and enter your PIN to pay.`;
    await payment.save();
    return {
      payment: payment.toPublic(),
      mode: 'mobile',
      instructions: payment.instructions,
    };
  }

  await payment.save();
  return { payment: payment.toPublic(), mode: 'redirect', redirectUrl: result.browserUrl };
};

/** Ask PayNow for the latest state of a pending payment. */
const refreshPayment = async (payment) => {
  if (!payment || payment.status !== 'pending' || !payment.pollUrl) return payment;

  const result = await paynow.checkStatus(payment.pollUrl);
  if (!result.ok) {
    payment.notes = result.error;
    await payment.save();
    return payment;
  }

  const status = String(result.status || '').toLowerCase();
  if (status === 'paid' || status === 'awaiting delivery') {
    return activatePayment(payment, {
      paynowReference: result.paynowReference,
      note: `Confirmed by PayNow (${result.status})`,
    });
  }

  if (['cancelled', 'failed', 'refunded', 'disputed'].includes(status)) {
    payment.status = status === 'failed' ? 'failed' : 'cancelled';
    payment.notes = `PayNow status: ${result.status}`;
    await payment.save();
  }

  return payment;
};

/** PayNow result URL payload (form encoded, order preserved for the hash). */
const handlePaynowResult = async (raw) => {
  const verified = paynow.verifyRaw(raw);
  if (!verified.ok) return { ok: false, reason: verified.error };
  const { map } = verified;

  const payment = await Payment.findOne({ reference: map.reference });
  if (!payment) return { ok: false, reason: 'UNKNOWN_REFERENCE' };

  const status = String(map.status || '').toLowerCase();
  if (status === 'paid' || status === 'awaiting delivery') {
    await activatePayment(payment, {
      paynowReference: map.paynowreference,
      note: `PayNow result: ${map.status}`,
    });
    return { ok: true, activated: true, payment };
  }

  if (['cancelled', 'failed', 'refunded', 'disputed'].includes(status)) {
    payment.status = status === 'failed' ? 'failed' : 'cancelled';
    payment.notes = `PayNow result: ${map.status}`;
    await payment.save();
    return { ok: true, activated: false, payment };
  }

  return { ok: true, activated: false, payment };
};

module.exports = {
  createTopup,
  refreshPayment,
  handlePaynowResult,
  activatePayment,
  newReference,
  MIN_TOPUP,
  MAX_TOPUP,
};
