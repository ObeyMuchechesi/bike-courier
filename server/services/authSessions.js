const crypto = require('crypto');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const splitToken = (value) => {
  const [id, secret, ...extra] = String(value || '').split('.');
  if (!id || !secret || extra.length) return null;
  return { id, secret };
};

const createSession = async (user, signToken, userAgent = '') => {
  const secret = crypto.randomBytes(32).toString('hex');
  const session = await AuthSession.create({
    user: user._id,
    refreshTokenHash: hash(secret),
    userAgent: String(userAgent).slice(0, 300),
  });
  return {
    token: signToken(user, session._id),
    refreshToken: `${session._id}.${secret}`,
  };
};

const refreshSession = async (refreshToken, signToken) => {
  const parts = splitToken(refreshToken);
  if (!parts || !/^[a-f\d]{24}$/i.test(parts.id)) return null;

  const session = await AuthSession.findOne({
    _id: parts.id,
    revokedAt: null,
  }).select('+refreshTokenHash');
  if (!session || !crypto.timingSafeEqual(Buffer.from(hash(parts.secret)), Buffer.from(session.refreshTokenHash))) {
    return null;
  }

  const user = await User.findById(session.user);
  if (!user) {
    session.revokedAt = new Date();
    await session.save();
    return null;
  }
  if (user.isBlocked) {
    session.revokedAt = new Date();
    await session.save();
    return { blocked: true };
  }
  if (user.role === 'rider' && user.fleet && user.fleetStatus === 'inactive') {
    session.revokedAt = new Date();
    await session.save();
    return { deactivated: true };
  }

  session.lastSeenAt = new Date();
  await session.save();
  return { user, token: signToken(user, session._id) };
};

const revokeSession = async (refreshToken) => {
  const parts = splitToken(refreshToken);
  if (!parts || !/^[a-f\d]{24}$/i.test(parts.id)) return false;

  const result = await AuthSession.findOneAndUpdate(
    { _id: parts.id, refreshTokenHash: hash(parts.secret), revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  return Boolean(result);
};

module.exports = { createSession, refreshSession, revokeSession };
