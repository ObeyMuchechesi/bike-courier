const express = require('express');
const SafetyEvent = require('../models/SafetyEvent');
const DeliveryRequest = require('../models/DeliveryRequest');
const User = require('../models/User');
const { notifyUsers } = require('../services/notifications');
const { auth } = require('../middleware/auth');

const router = express.Router();

const fail = (status, code, message) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
};

// Rider raises an SOS during an active delivery.
router.post('/sos', auth('rider'), async (req, res, next) => {
  try {
    const deliveryId = req.body.deliveryId;
    let delivery = null;

    if (deliveryId) {
      delivery = await DeliveryRequest.findOne({
        _id: deliveryId,
        assignedRider: req.user._id,
        status: { $in: ['assigned', 'picked_up', 'in_transit'] },
      }).select('title lastRiderLocation');
      if (!delivery) throw fail(404, 'NOT_FOUND', 'That delivery is not active for you.');
    }

    const coords = delivery?.lastRiderLocation?.coordinates || req.user.location?.coordinates;
    const event = await SafetyEvent.create({
      rider: req.user._id,
      delivery: delivery?._id,
      location: Array.isArray(coords) && coords.length === 2 ? coords : undefined,
      note: String(req.body.note || '').trim().slice(0, 300),
    });
    const admins = await User.find({ role: 'superadmin', isBlocked: false }).select('_id');
    await notifyUsers(admins.map((admin) => admin._id), {
      type: 'sos_alert',
      title: 'Rider SOS alert',
      body: `${req.user.name} raised an emergency alert${delivery ? ` during "${delivery.title}"` : ''}.`,
      url: '/superadmin',
      data: { sosId: String(event._id), deliveryId: delivery ? String(delivery._id) : '' },
    });

    res.status(201).json({
      sos: event.toPublic(),
      message: 'SOS logged. Our team can see your last shared location.',
    });
  } catch (err) {
    next(err);
  }
});

// Admin triage queue.
router.get('/sos', auth('admin', 'superadmin'), async (req, res, next) => {
  try {
    const events = await SafetyEvent.find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('rider', 'name phone')
      .populate('delivery', 'title status');
    res.json({ events: events.map((event) => event.toPublic()) });
  } catch (err) {
    next(err);
  }
});

router.patch('/sos/:id', auth('admin', 'superadmin'), async (req, res, next) => {
  try {
    const event = await SafetyEvent.findById(req.params.id);
    if (!event) throw fail(404, 'NOT_FOUND', 'That SOS no longer exists.');

    event.status = req.body.status === 'open' ? 'open' : 'handled';
    event.handledAt = event.status === 'handled' ? new Date() : undefined;
    event.handledBy = event.status === 'handled' ? req.user._id : undefined;
    await event.save();
    await event.populate('rider', 'name phone');
    await event.populate('delivery', 'title status');

    res.json({ event: event.toPublic() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
