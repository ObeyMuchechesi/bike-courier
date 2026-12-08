const express = require('express');
const Notification = require('../models/Notification');
const NotificationSubscription = require('../models/NotificationSubscription');
const { auth } = require('../middleware/auth');
const { pushConfigured } = require('../services/notifications');

const router = express.Router();
router.use(auth());

router.get('/', async (req, res, next) => {
  try {
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(30),
      Notification.countDocuments({ user: req.user._id, readAt: null }),
    ]);
    res.json({
      notifications: notifications.map((notification) => notification.toPublic()),
      unreadCount,
      pushConfigured: pushConfigured(),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/read', async (req, res, next) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id, readAt: null },
      { $set: { readAt: new Date() } },
      { new: true }
    );
    if (!notification) return res.status(404).json({ error: 'NOT_FOUND', message: 'Notification not found.' });
    res.json({ notification: notification.toPublic() });
  } catch (err) {
    next(err);
  }
});

router.post('/read-all', async (req, res, next) => {
  try {
    const result = await Notification.updateMany(
      { user: req.user._id, readAt: null },
      { $set: { readAt: new Date() } }
    );
    res.json({ markedRead: result.modifiedCount });
  } catch (err) {
    next(err);
  }
});

router.post('/subscriptions', async (req, res, next) => {
  try {
    if (!pushConfigured()) {
      return res.status(503).json({
        error: 'PUSH_NOT_CONFIGURED',
        message: 'Browser push is not configured on the server. In-app notifications remain available.',
      });
    }
    const token = String(req.body.token || '').trim();
    if (token.length < 20 || token.length > 4096) {
      return res.status(400).json({ error: 'BAD_PUSH_TOKEN', message: 'The browser notification token is invalid.' });
    }
    await NotificationSubscription.findOneAndUpdate(
      { token },
      {
        $set: { user: req.user._id, userAgent: req.get('user-agent') || '', lastSeenAt: new Date() },
        $setOnInsert: { token },
      },
      { upsert: true, new: true, runValidators: true }
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.delete('/subscriptions', async (req, res, next) => {
  try {
    const token = String(req.body.token || '').trim();
    if (!token) return res.status(400).json({ error: 'BAD_PUSH_TOKEN', message: 'A token is required.' });
    await NotificationSubscription.deleteOne({ token, user: req.user._id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
