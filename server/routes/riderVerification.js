const express = require('express');
const User = require('../models/User');
const Media = require('../models/Media');
const FleetVehicle = require('../models/FleetVehicle');
const { auth } = require('../middleware/auth');

const router = express.Router();
const MAX_PHOTO_BYTES = 400 * 1024;
const BIKE_FEATURES = new Set([
  'helmet',
  'rear_carrier',
  'lockable_box',
  'insulated_box',
  'phone_mount',
  'reflective_gear',
]);

const fail = (status, code, message) => {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
};

const cleanIdNumber = (value) => String(value || '').trim().replace(/\s+/g, '');

router.get('/me', auth('rider'), async (req, res, next) => {
  try {
    const managedVehicle =
      req.user.fleet && req.user.fleetVehicle && req.user.fleetStatus === 'active'
        ? await FleetVehicle.findOne({
            _id: req.user.fleetVehicle,
            fleet: req.user.fleet,
            assignedRider: req.user._id,
            isActive: true,
          }).select('label registration vehicleType')
        : null;
    await req.user.populate([
      { path: 'riderVerification.profilePhoto', select: '_id kind' },
      { path: 'riderVerification.bikePhoto', select: '_id kind' },
    ]);
    const verification = req.user.riderVerification;
    res.json({
      verification: {
        status: verification?.status || 'not_submitted',
        vehicleRegistration: managedVehicle?.registration || verification?.vehicleRegistration || '',
        bikeDetails: managedVehicle?.label || verification?.bikeDetails || '',
        vehicleManaged: Boolean(req.user.fleet && req.user.fleetVehicle && req.user.fleetStatus === 'active'),
        bikeFeatures: verification?.bikeFeatures || [],
        profilePhoto: verification?.profilePhoto?._id || verification?.profilePhoto || null,
        bikePhoto: verification?.bikePhoto?._id || verification?.bikePhoto || null,
        submittedAt: verification?.submittedAt || null,
        rejectionReason: verification?.status === 'rejected' ? verification.rejectionReason || '' : '',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/photos', auth('rider'), async (req, res, next) => {
  try {
    const kind = String(req.body.kind || '');
    if (!['rider_photo', 'bike_photo'].includes(kind)) {
      throw fail(400, 'BAD_KIND', 'Choose a rider or bike photo.');
    }

    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
      String(req.body.dataUrl || '')
    );
    if (!match) throw fail(400, 'BAD_PHOTO', 'Use a JPEG, PNG or WebP photo.');
    const base64 = match[2];
    const bytes = Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
    if (bytes > MAX_PHOTO_BYTES) {
      throw fail(413, 'PHOTO_TOO_LARGE', 'That photo is too large. Choose a smaller image.');
    }

    const media = await Media.create({
      owner: req.user._id,
      kind,
      mime: match[1],
      bytes,
      data: base64,
    });
    res.status(201).json({ photo: { _id: media._id, kind } });
  } catch (err) {
    next(err);
  }
});

router.put('/me', auth('rider'), async (req, res, next) => {
  try {
    const idNumber = cleanIdNumber(req.body.idNumber);
    const managedVehicle =
      req.user.fleet && req.user.fleetVehicle && req.user.fleetStatus === 'active'
        ? await FleetVehicle.findOne({
            _id: req.user.fleetVehicle,
            fleet: req.user.fleet,
            assignedRider: req.user._id,
            isActive: true,
          }).select('label registration vehicleType')
        : null;
    if (req.user.fleet && req.user.fleetVehicle && req.user.fleetStatus === 'active' && !managedVehicle) {
      throw fail(409, 'FLEET_VEHICLE_UNAVAILABLE', 'Ask your fleet manager to activate or reassign your bike before submitting verification.');
    }
    const registration = String(managedVehicle?.registration || req.body.vehicleRegistration || '')
      .trim()
      .toUpperCase();
    const bikeDetails = String(managedVehicle?.label || req.body.bikeDetails || '').trim();
    const vehicleType = managedVehicle?.vehicleType || req.user.vehicleType;
    const profilePhotoId = String(req.body.profilePhotoId || '');
    const bikePhotoId = String(req.body.bikePhotoId || '');
    const features = Array.isArray(req.body.bikeFeatures) ? req.body.bikeFeatures : [];

    if (idNumber.length < 3 || idNumber.length > 60 || !/^[A-Za-z0-9-]+$/.test(idNumber)) {
      throw fail(400, 'BAD_ID_NUMBER', 'Enter a valid national ID number.');
    }
    if (vehicleType !== 'bicycle' && !/^[A-Z0-9 -]{2,30}$/.test(registration)) {
      throw fail(
        400,
        'BAD_REGISTRATION',
        managedVehicle
          ? 'Ask your fleet manager to add the bike registration before submitting verification.'
          : 'Enter the bike number plate.'
      );
    }
    if (bikeDetails.length > 120) throw fail(400, 'BAD_BIKE_DETAILS', 'Bike details must be 120 characters or fewer.');
    if (!Array.isArray(req.body.bikeFeatures) || features.length > BIKE_FEATURES.size || features.some((item) => !BIKE_FEATURES.has(item))) {
      throw fail(400, 'BAD_BIKE_FEATURES', 'Choose valid bike features.');
    }
    if (!/^[a-f\d]{24}$/i.test(profilePhotoId)) {
      throw fail(400, 'RIDER_PHOTO_REQUIRED', 'Add a clear photo of yourself.');
    }

    const riderPhoto = await Media.exists({
      _id: profilePhotoId,
      owner: req.user._id,
      kind: 'rider_photo',
      delivery: null,
    });
    if (!riderPhoto) throw fail(400, 'RIDER_PHOTO_REQUIRED', 'Upload your rider photo again.');

    let bikePhoto = null;
    if (bikePhotoId) {
      if (!/^[a-f\d]{24}$/i.test(bikePhotoId)) {
        throw fail(400, 'BAD_BIKE_PHOTO', 'Choose a valid bike photo.');
      }
      bikePhoto = await Media.exists({
        _id: bikePhotoId,
        owner: req.user._id,
        kind: 'bike_photo',
        delivery: null,
      });
      if (!bikePhoto) throw fail(400, 'BAD_BIKE_PHOTO', 'Upload your bike photo again.');
    }

    const oldPhotos = [
      req.user.riderVerification?.profilePhoto,
      req.user.riderVerification?.bikePhoto,
    ].filter(Boolean);

    req.user.riderVerification = {
      status: 'pending',
      idNumber,
      vehicleRegistration: registration,
      bikeDetails,
      bikeFeatures: [...new Set(features)],
      profilePhoto: profilePhotoId,
      bikePhoto: bikePhoto ? bikePhotoId : undefined,
      submittedAt: new Date(),
      reviewedAt: null,
      reviewedBy: null,
      rejectionReason: '',
    };
    req.user.isAvailable = false;
    await req.user.save();

    const retainedPhotos = [profilePhotoId, bikePhotoId].filter(Boolean);
    await Media.deleteMany({
      _id: { $in: oldPhotos.filter((id) => !retainedPhotos.includes(String(id))) },
      owner: req.user._id,
      delivery: null,
    });

    res.json({
      verification: {
        status: req.user.riderVerification.status,
        submittedAt: req.user.riderVerification.submittedAt,
      },
      user: req.user.toPublic(),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
