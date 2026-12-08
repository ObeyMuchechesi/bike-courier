const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Bid = require('../models/Bid');
const DeliveryRequest = require('../models/DeliveryRequest');
const Fleet = require('../models/Fleet');
const wallet = require('../services/wallet');
const paynow = require('../services/paynow');
const { fees } = require('../config/fees');
const { signToken, auth } = require('../middleware/auth');
const authSessions = require('../services/authSessions');
const { rollbackNewAccount } = require('../services/provisioning');
const { validEmail, normalizePhone } = require('../services/money');

const router = express.Router();

const VEHICLES = ['bicycle', 'scooter', 'motorcycle'];

const cleanCapacity = (value) => {
  const kg = Number(value);
  if (!Number.isFinite(kg)) return undefined;
  return Math.min(10, Math.max(1, Math.round(kg * 10) / 10));
};

const sessionPayload = async (user, userAgent) => {
  const account = await wallet.ensureWallet(user._id);
  const session = await authSessions.createSession(user, signToken, userAgent);
  return {
    ...session,
    user: user.toPublic(),
    wallet: { balance: account.balance, currency: account.currency },
    fees: fees(),
    payments: { paynow: paynow.isConfigured() },
  };
};

const refreshedPayload = async (user, token) => {
  const account = await wallet.ensureWallet(user._id);
  return {
    token,
    user: user.toPublic(),
    wallet: { balance: account.balance, currency: account.currency },
    fees: fees(),
    payments: { paynow: paynow.isConfigured() },
  };
};

const badRequest = (message, code = 'VALIDATION') => {
  const error = new Error(message);
  error.status = 400;
  error.code = code;
  return error;
};

router.post('/register', async (req, res, next) => {
  let user;
  try {
    const {
      name,
      email,
      password,
      role,
      phone,
      vehicleType,
      carrierCapacityKg,
      hasInsulatedBox,
      fleetName,
    } =
      req.body || {};
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').toLowerCase().trim();
    const requestedRole = String(role || '').toLowerCase();

    if (cleanName.length < 2) throw badRequest('Enter your full name.');
    if (!validEmail(cleanEmail)) throw badRequest('Enter a valid email address.');
    if (String(password || '').length < 8) throw badRequest('Use a password of at least 8 characters.');
    if (!['client', 'rider', 'fleet_owner'].includes(requestedRole)) {
      throw badRequest('Choose whether you are sending deliveries, riding or managing a fleet.');
    }
    if (requestedRole === 'rider' && normalizePhone(phone).length < 10) {
      throw badRequest('Riders need a phone number so clients can reach them.');
    }
    if (requestedRole === 'fleet_owner' && String(fleetName || '').trim().length < 2) {
      throw badRequest('Enter your fleet or business name.');
    }

    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      const error = new Error('An account with that email already exists.');
      error.status = 409;
      error.code = 'EMAIL_TAKEN';
      throw error;
    }

    user = await User.create({
      name: cleanName,
      email: cleanEmail,
      password: await bcrypt.hash(String(password), 10),
      role: requestedRole,
      phone: normalizePhone(phone) || undefined,
      vehicleType: requestedRole === 'rider' ? (VEHICLES.includes(vehicleType) ? vehicleType : 'motorcycle') : undefined,
      carrierCapacityKg: requestedRole === 'rider' ? cleanCapacity(carrierCapacityKg) ?? 5 : undefined,
      hasInsulatedBox: requestedRole === 'rider' ? Boolean(hasInsulatedBox) : undefined,
      isAvailable: false,
    });

    if (requestedRole === 'fleet_owner') {
      await Fleet.create({
        owner: user._id,
        name: String(fleetName).trim(),
        contactPhone: normalizePhone(phone) || undefined,
      });
    }

    const bonus = fees().signupBonus;
    if (bonus > 0) {
      await wallet.credit(user._id, bonus, 'bonus', {
        description: 'Welcome credit — try a bid on us',
      });
    }

    res.status(201).json(await sessionPayload(user, req.get('user-agent')));
  } catch (err) {
    if (user) {
      try {
        await rollbackNewAccount(user._id);
      } catch (cleanupError) {
        console.error('Could not roll back a partially created account.', cleanupError);
      }
    }
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const user = await User.findOne({ email: String(email || '').toLowerCase().trim() }).select('+password');
    if (!user || !(await bcrypt.compare(String(password || ''), user.password))) {
      const error = new Error('Email or password is incorrect.');
      error.status = 401;
      error.code = 'BAD_CREDENTIALS';
      throw error;
    }
    if (user.isBlocked) {
      const error = new Error('This account has been suspended.');
      error.status = 403;
      error.code = 'BLOCKED';
      throw error;
    }
    if (user.role === 'rider' && user.fleet && user.fleetStatus === 'inactive') {
      const error = new Error('Your rider account has been deactivated by its fleet manager.');
      error.status = 403;
      error.code = 'FLEET_DEACTIVATED';
      throw error;
    }

    user.lastLoginAt = new Date();
    await user.save();

    res.json(await sessionPayload(user, req.get('user-agent')));
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const refreshed = await authSessions.refreshSession(req.body?.refreshToken, signToken);
    if (!refreshed) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Session is no longer available. Sign in again.' });
    }
    if (refreshed.blocked) {
      return res.status(403).json({ error: 'BLOCKED', message: 'This account has been suspended.' });
    }
    if (refreshed.deactivated) {
      return res.status(403).json({
        error: 'FLEET_DEACTIVATED',
        message: 'Your rider account has been deactivated by its fleet manager.',
      });
    }
    res.json(await refreshedPayload(refreshed.user, refreshed.token));
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    await authSessions.revokeSession(req.body?.refreshToken);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', auth(), async (req, res, next) => {
  try {
    const account = await wallet.ensureWallet(req.user._id);
    const legacySession =
      req.authSessionId ? {} : await authSessions.createSession(req.user, signToken, req.get('user-agent'));
    res.json({
      ...legacySession,
      user: req.user.toPublic(),
      wallet: { balance: account.balance, currency: account.currency },
      fees: fees(),
      payments: { paynow: paynow.isConfigured() },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/me', auth(), async (req, res, next) => {
  try {
    const { name, phone, vehicleType, carrierCapacityKg, hasInsulatedBox, hasPhoneMount, isAvailable, returnTripEnabled, location } =
      req.body || {};
    const user = req.user;
    const verifiedBeforeUpdate = user.riderVerification?.status === 'verified';
    const identityChanged =
      user.role === 'rider' &&
      ((name !== undefined && String(name).trim() !== user.name) ||
        (phone !== undefined && normalizePhone(phone) !== (user.phone || '')) ||
        (vehicleType !== undefined && vehicleType !== user.vehicleType));
    const fleetManagesVehicle =
      user.role === 'rider' && user.fleet && user.fleetVehicle && user.fleetStatus === 'active';
    if (
      fleetManagesVehicle &&
      [vehicleType, carrierCapacityKg, hasInsulatedBox].some((value) => value !== undefined)
    ) {
      const error = new Error('Your fleet manager controls the assigned bike and its capacity.');
      error.status = 403;
      error.code = 'FLEET_VEHICLE_MANAGED';
      throw error;
    }

    if (name !== undefined) {
      const clean = String(name).trim();
      if (clean.length < 2) throw badRequest('Enter your full name.');
      user.name = clean;
    }
    if (phone !== undefined) user.phone = normalizePhone(phone);
    if (vehicleType !== undefined && user.role === 'rider') {
      if (!VEHICLES.includes(vehicleType)) throw badRequest('Choose a bicycle, scooter or motorcycle.');
      user.vehicleType = vehicleType;
    }
    if (carrierCapacityKg !== undefined && user.role === 'rider') {
      const capacity = cleanCapacity(carrierCapacityKg);
      if (!capacity) throw badRequest('Carrier capacity must be between 1 and 10 kg.');
      user.carrierCapacityKg = capacity;
    }
    if (hasInsulatedBox !== undefined && user.role === 'rider') user.hasInsulatedBox = Boolean(hasInsulatedBox);
    if (hasPhoneMount !== undefined && user.role === 'rider') user.hasPhoneMount = Boolean(hasPhoneMount);
    if (isAvailable !== undefined && user.role === 'rider') {
      if (isAvailable && user.riderVerification?.status !== 'verified') {
        const error = new Error('Submit your rider verification details before going online.');
        error.status = 403;
        error.code = 'RIDER_VERIFICATION_REQUIRED';
        throw error;
      }
      user.isAvailable = Boolean(isAvailable);
    }
    if (returnTripEnabled !== undefined && user.role === 'rider') {
      user.returnTripEnabled = Boolean(returnTripEnabled);
    }
    if (location && location.lat !== undefined && location.lng !== undefined) {
      const lat = Number(location.lat);
      const lng = Number(location.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw badRequest('That location could not be read.');
      }
      const locationUpdatedAt = new Date();
      user.location = { type: 'Point', coordinates: [lng, lat], updatedAt: locationUpdatedAt };
      user.lastLocationUpdate = locationUpdatedAt;
    }

    if (verifiedBeforeUpdate && identityChanged) {
      user.riderVerification.status = 'not_submitted';
      user.riderVerification.reviewedAt = null;
      user.riderVerification.reviewedBy = null;
      user.riderVerification.rejectionReason = '';
      user.isAvailable = false;
    }

    await user.save();
    if (verifiedBeforeUpdate && identityChanged) {
      const pendingBids = await Bid.find({ rider: user._id, status: 'pending' }).select('deliveryRequest');
      await Bid.updateMany(
        { rider: user._id, status: 'pending' },
        { $set: { status: 'withdrawn' } }
      );
      const bidCounts = new Map();
      pendingBids.forEach((bid) => {
        const id = String(bid.deliveryRequest);
        bidCounts.set(id, (bidCounts.get(id) || 0) + 1);
      });
      await Promise.all(
        [...bidCounts].map(([deliveryId, count]) =>
          DeliveryRequest.updateOne(
            { _id: deliveryId, bidCount: { $gte: count } },
            { $inc: { bidCount: -count } }
          )
        )
      );
    }
    res.json({ user: user.toPublic() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
