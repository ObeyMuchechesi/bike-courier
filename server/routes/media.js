const express = require('express');
const Media = require('../models/Media');
const DeliveryRequest = require('../models/DeliveryRequest');
const User = require('../models/User');
const { auth } = require('../middleware/auth');

const router = express.Router();

router.get('/:id', auth(), async (req, res, next) => {
  try {
    const media = await Media.findById(req.params.id);
    if (!media) return res.status(404).json({ error: 'NOT_FOUND', message: 'That photo no longer exists.' });

    const isAdmin = ['admin', 'superadmin'].includes(req.user.role);
    if (media.delivery) {
      if (!isAdmin) {
        const job = await DeliveryRequest.findById(media.delivery).select('client assignedRider');
        const allowed =
          job &&
          (String(job.client) === String(req.user._id) ||
            String(job.assignedRider || '') === String(req.user._id));
        if (!allowed) {
          return res.status(403).json({ error: 'FORBIDDEN', message: 'You cannot view this photo.' });
        }
      }
    } else {
      const owner = await User.findById(media.owner).select(
        'riderVerification.status riderVerification.profilePhoto riderVerification.bikePhoto'
      );
      const ownsMedia = String(media.owner) === String(req.user._id);
      const publicProfile =
        req.user.role === 'client' &&
        owner?.riderVerification?.status === 'verified' &&
        [owner.riderVerification.profilePhoto, owner.riderVerification.bikePhoto]
          .filter(Boolean)
          .some((id) => String(id) === String(media._id));
      if (!ownsMedia && !isAdmin && !publicProfile) {
        return res.status(403).json({ error: 'FORBIDDEN', message: 'You cannot view this photo.' });
      }
    }

    const buffer = Buffer.from(media.data, 'base64');
    res.set({
      'Content-Type': media.mime,
      'Content-Length': String(buffer.length),
      'Cache-Control': 'private, max-age=86400',
    });
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
