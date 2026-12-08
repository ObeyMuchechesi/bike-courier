const admin = require('firebase-admin');
const Notification = require('../models/Notification');
const NotificationSubscription = require('../models/NotificationSubscription');

const firebaseApp = () => {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  let credential;
  try {
    credential = JSON.parse(raw);
  } catch (error) {
    throw new Error(`FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON: ${error.message}`);
  }
  return admin.initializeApp({ credential: admin.credential.cert(credential) });
};

const pushConfigured = () => Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);

const sendPush = async (userId, notification) => {
  const app = firebaseApp();
  if (!app) return;
  const subscriptions = await NotificationSubscription.find({ user: userId }).select('+token');
  if (!subscriptions.length) return;

  const result = await admin.messaging(app).sendEachForMulticast({
    tokens: subscriptions.map((subscription) => subscription.token),
    notification: { title: notification.title, body: notification.body },
    data: {
      url: notification.url || '/',
      notificationId: String(notification._id),
      type: notification.type,
    },
  });
  const staleIds = result.responses
    .map((response, index) => ({ response, subscription: subscriptions[index] }))
    .filter(({ response }) =>
      ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(
        response.error?.code
      )
    )
    .map(({ subscription }) => subscription._id);
  if (staleIds.length) await NotificationSubscription.deleteMany({ _id: { $in: staleIds } });

  const failures = result.responses.filter((response) => !response.success);
  if (failures.length > staleIds.length) {
    console.error('Firebase push delivery failed for one or more subscriptions.', failures.map((item) => item.error?.code));
  }
};

const notifyUser = async (userId, details) => {
  const notification = await Notification.create({
    user: userId,
    type: details.type,
    title: details.title,
    body: details.body,
    url: details.url || '/',
    data: details.data,
  });
  try {
    await sendPush(userId, notification);
  } catch (error) {
    console.error('Firebase push could not be sent; the in-app notification was saved.', error.message);
  }
  return notification;
};

const notifyUsers = async (userIds, details) => {
  const ids = [...new Set(userIds.filter(Boolean).map(String))];
  const results = await Promise.allSettled(ids.map((id) => notifyUser(id, details)));
  const failures = results.filter((result) => result.status === 'rejected');
  if (failures.length) console.error('Could not save one or more in-app notifications.', failures.map((item) => item.reason?.message));
};

module.exports = { notifyUser, notifyUsers, pushConfigured };
