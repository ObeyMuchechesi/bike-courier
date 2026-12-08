const jwt = require('jsonwebtoken');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');

const secret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') throw new Error('JWT_SECRET is required in production.');
  return 'dev-secret-change-me';
};

const signToken = (user, sessionId) =>
  jwt.sign({ id: user._id, role: user.role, sid: String(sessionId) }, secret(), { expiresIn: '15m' });

/**
 * auth()        - any signed-in user
 * auth('rider') - restrict to a role
 */
const auth = (...roles) => async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sign in to continue.' });
    }

    const payload = jwt.verify(token, secret());
    if (payload.sid) {
      const session = await AuthSession.findOne({
        _id: payload.sid,
        user: payload.id,
        revokedAt: null,
      }).select('_id');
      if (!session) {
        return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Session has been signed out.' });
      }
      req.authSessionId = session._id;
    }
    const user = await User.findById(payload.id);
    if (!user) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Account no longer exists.' });
    }
    if (user.isBlocked) {
      return res.status(403).json({ error: 'BLOCKED', message: 'This account has been suspended.' });
    }
    if (user.role === 'rider' && user.fleet && user.fleetStatus === 'inactive') {
      return res.status(403).json({
        error: 'FLEET_DEACTIVATED',
        message: 'Your rider account has been deactivated by its fleet manager.',
      });
    }
    if (roles.length && !roles.includes(user.role)) {
      return res.status(403).json({
        error: 'FORBIDDEN',
        message: `This action is limited to ${roles.join(' or ')} accounts.`,
      });
    }

    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Session expired. Sign in again.' });
  }
};

module.exports = { signToken, auth };
