const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { afterEach, beforeEach, test } = require('node:test');

const authSessionPath = require.resolve('../models/AuthSession');
const userPath = require.resolve('../models/User');
const servicePath = require.resolve('../services/authSessions');
const sessionId = '0123456789abcdef01234567';

let originalAuthSession;
let originalUser;
let state;
let authSessions;

const signToken = (user, id) => `access:${user._id}:${id}`;

beforeEach(() => {
  originalAuthSession = require.cache[authSessionPath];
  originalUser = require.cache[userPath];
  state = { session: null, user: null };

  const fakeSessionModel = {
    create: async (data) => {
      state.session = {
        ...data,
        _id: sessionId,
        revokedAt: null,
        saveCount: 0,
        async save() {
          this.saveCount += 1;
        },
      };
      return state.session;
    },
    findOne: (filter) => ({
      select: async () => {
        if (
          state.session &&
          String(state.session._id) === String(filter._id) &&
          state.session.revokedAt === null
        ) {
          return state.session;
        }
        return null;
      },
    }),
    findOneAndUpdate: async (filter, update) => {
      if (
        !state.session ||
        String(state.session._id) !== String(filter._id) ||
        state.session.refreshTokenHash !== filter.refreshTokenHash ||
        state.session.revokedAt !== null
      ) {
        return null;
      }
      state.session.revokedAt = update.$set.revokedAt;
      return state.session;
    },
  };
  const fakeUserModel = {
    findById: async (id) => (String(id) === String(state.session?.user) ? state.user : null),
  };

  require.cache[authSessionPath] = {
    id: authSessionPath,
    filename: authSessionPath,
    loaded: true,
    exports: fakeSessionModel,
  };
  require.cache[userPath] = {
    id: userPath,
    filename: userPath,
    loaded: true,
    exports: fakeUserModel,
  };
  delete require.cache[servicePath];
  authSessions = require(servicePath);
});

afterEach(() => {
  delete require.cache[servicePath];
  if (originalAuthSession) require.cache[authSessionPath] = originalAuthSession;
  else delete require.cache[authSessionPath];
  if (originalUser) require.cache[userPath] = originalUser;
  else delete require.cache[userPath];
});

test('createSession stores a hashed refresh secret and caps user-agent length', async () => {
  const user = { _id: 'rider-1', role: 'rider' };
  const created = await authSessions.createSession(user, signToken, 'x'.repeat(350));
  const [id, secret] = created.refreshToken.split('.');

  assert.equal(id, sessionId);
  assert.equal(created.token, `access:${user._id}:${sessionId}`);
  assert.equal(state.session.refreshTokenHash, crypto.createHash('sha256').update(secret).digest('hex'));
  assert.notEqual(state.session.refreshTokenHash, secret);
  assert.equal(state.session.userAgent.length, 300);
});

test('refreshSession returns a new access token and updates lastSeenAt', async () => {
  const user = { _id: 'rider-1', role: 'rider', isBlocked: false, fleetStatus: 'active' };
  state.user = user;
  const created = await authSessions.createSession(user, signToken);
  const before = Date.now();

  const refreshed = await authSessions.refreshSession(created.refreshToken, signToken);

  assert.equal(refreshed.user, user);
  assert.equal(refreshed.token, `access:${user._id}:${sessionId}`);
  assert.ok(state.session.lastSeenAt.getTime() >= before);
  assert.equal(state.session.saveCount, 1);
});

test('refreshSession rejects malformed and incorrect refresh tokens', async () => {
  const user = { _id: 'rider-1', role: 'rider', isBlocked: false, fleetStatus: 'active' };
  state.user = user;
  const created = await authSessions.createSession(user, signToken);

  assert.equal(await authSessions.refreshSession('bad-token', signToken), null);
  assert.equal(await authSessions.refreshSession(`${sessionId}.wrong-secret`, signToken), null);
  assert.equal(state.session.saveCount, 0);
});

test('refreshSession revokes blocked, deactivated, and deleted accounts', async (t) => {
  await t.test('blocked account', async () => {
    const user = { _id: 'rider-1', role: 'rider', isBlocked: true, fleetStatus: 'active' };
    state.user = user;
    const created = await authSessions.createSession(user, signToken);
    const result = await authSessions.refreshSession(created.refreshToken, signToken);
    assert.deepEqual(result, { blocked: true });
    assert.ok(state.session.revokedAt instanceof Date);
  });

  await t.test('deactivated fleet rider', async () => {
    const user = {
      _id: 'rider-1',
      role: 'rider',
      isBlocked: false,
      fleet: 'fleet-1',
      fleetStatus: 'inactive',
    };
    state.user = user;
    const created = await authSessions.createSession(user, signToken);
    const result = await authSessions.refreshSession(created.refreshToken, signToken);
    assert.deepEqual(result, { deactivated: true });
    assert.ok(state.session.revokedAt instanceof Date);
  });

  await t.test('deleted account', async () => {
    const user = { _id: 'rider-1', role: 'rider' };
    state.user = user;
    const created = await authSessions.createSession(user, signToken);
    state.user = null;
    const result = await authSessions.refreshSession(created.refreshToken, signToken);
    assert.equal(result, null);
    assert.ok(state.session.revokedAt instanceof Date);
  });
});

test('revokeSession invalidates the refresh token', async () => {
  const user = { _id: 'client-1', role: 'client' };
  const created = await authSessions.createSession(user, signToken);

  assert.equal(await authSessions.revokeSession(created.refreshToken), true);
  assert.ok(state.session.revokedAt instanceof Date);
  assert.equal(await authSessions.refreshSession(created.refreshToken, signToken), null);
});
