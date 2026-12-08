const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const Fleet = require('../models/Fleet');
const FleetVehicle = require('../models/FleetVehicle');
const FleetInvitation = require('../models/FleetInvitation');
const User = require('../models/User');
const Bid = require('../models/Bid');
const DeliveryRequest = require('../models/DeliveryRequest');
const wallet = require('../services/wallet');
const authSessions = require('../services/authSessions');
const { signToken, auth } = require('../middleware/auth');
const { fees } = require('../config/fees');
const paynow = require('../services/paynow');
const { validEmail, normalizePhone } = require('../services/money');
const { notifyUsers } = require('../services/notifications');
const { rollbackNewAccount } = require('../services/provisioning');
const AuthSession = require('../models/AuthSession');
const NotificationSubscription = require('../models/NotificationSubscription');

const router = express.Router();
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
const vehicleTypes = ['bicycle', 'scooter', 'motorcycle'];
const ACTIVE_DELIVERY_STATUSES = ['assigned', 'picked_up', 'in_transit'];

const requireFleet = async (ownerId) => {
  const fleet = await Fleet.findOne({ owner: ownerId });
  if (!fleet) throw fail(404, 'FLEET_NOT_FOUND', 'No fleet is attached to this account.');
  return fleet;
};

router.get('/dashboard', auth('fleet_owner'), async (req, res, next) => {
  try {
    const fleet = await requireFleet(req.user._id);
    const [riders, vehicles, deliveryStats, deliveries] = await Promise.all([
      User.find({ fleet: fleet._id, role: 'rider' })
        .select('name email phone fleetStatus fleetVehicle totalDeliveries lastLoginAt createdAt')
        .populate('fleetVehicle', 'label registration vehicleType'),
      FleetVehicle.find({ fleet: fleet._id }).sort({ createdAt: -1 }),
      DeliveryRequest.aggregate([
        { $match: { assignedFleet: fleet._id } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
            active: {
              $sum: {
                $cond: [{ $in: ['$status', ['assigned', 'picked_up', 'in_transit']] }, 1, 0],
              },
            },
            grossFare: {
              $sum: {
                $cond: [{ $eq: ['$status', 'delivered'] }, { $ifNull: ['$finalAmount', 0] }, 0],
              },
            },
          },
        },
      ]),
      DeliveryRequest.find({ assignedFleet: fleet._id })
        .populate('assignedRider', 'name')
        .sort({ updatedAt: -1 })
        .limit(12)
        .select('title status finalAmount distanceKm updatedAt assignedRider'),
    ]);

    const riderStats = await DeliveryRequest.aggregate([
      { $match: { assignedFleet: fleet._id, assignedRider: { $ne: null } } },
      {
        $group: {
          _id: '$assignedRider',
          deliveries: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
          active: {
            $sum: { $cond: [{ $in: ['$status', ['assigned', 'picked_up', 'in_transit']] }, 1, 0] },
          },
          grossFare: {
            $sum: {
              $cond: [{ $eq: ['$status', 'delivered'] }, { $ifNull: ['$finalAmount', 0] }, 0],
            },
          },
          lastActivityAt: { $max: '$updatedAt' },
        },
      },
    ]);
    const statsByRider = new Map(riderStats.map((row) => [String(row._id), row]));
    const totals = deliveryStats[0] || { total: 0, delivered: 0, active: 0, grossFare: 0 };

    res.json({
      fleet: { _id: fleet._id, name: fleet.name, contactPhone: fleet.contactPhone || '' },
      stats: {
        activeRiders: riders.filter((rider) => rider.fleetStatus === 'active').length,
        totalRiders: riders.length,
        activeBikes: vehicles.filter((vehicle) => vehicle.isActive).length,
        totalBikes: vehicles.length,
        deliveries: totals.total,
        completed: totals.delivered,
        activeDeliveries: totals.active,
        grossFare: totals.grossFare,
      },
      riders: riders.map((rider) => ({
        ...rider.toObject(),
        activity: statsByRider.get(String(rider._id)) || {
          deliveries: 0,
          completed: 0,
          active: 0,
          grossFare: 0,
          lastActivityAt: null,
        },
      })),
      vehicles,
      recentDeliveries: deliveries.map((delivery) => ({
        _id: delivery._id,
        title: delivery.title,
        status: delivery.status,
        finalAmount: delivery.finalAmount ?? null,
        distanceKm: delivery.distanceKm ?? null,
        updatedAt: delivery.updatedAt,
        riderName: delivery.assignedRider?.name || 'Rider',
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/bikes', auth('fleet_owner'), async (req, res, next) => {
  try {
    const fleet = await requireFleet(req.user._id);
    const label = String(req.body.label || '').trim();
    const registration = String(req.body.registration || '').trim().toUpperCase();
    const vehicleType = String(req.body.vehicleType || 'motorcycle');
    const carrierCapacityKg = Number(req.body.carrierCapacityKg || 5);
    if (label.length < 2) throw fail(400, 'BAD_BIKE', 'Give this bike a name or model.');
    if (!vehicleTypes.includes(vehicleType)) throw fail(400, 'BAD_BIKE_TYPE', 'Choose a valid bike type.');
    if (!Number.isFinite(carrierCapacityKg) || carrierCapacityKg < 1 || carrierCapacityKg > 10) {
      throw fail(400, 'BAD_CAPACITY', 'Bike capacity must be between 1 and 10 kg.');
    }
    if (registration && await FleetVehicle.exists({ fleet: fleet._id, registration })) {
      throw fail(409, 'DUPLICATE_REGISTRATION', 'That registration is already in this fleet.');
    }
    const vehicle = await FleetVehicle.create({
      fleet: fleet._id,
      label,
      registration: registration || undefined,
      vehicleType,
      carrierCapacityKg,
      hasInsulatedBox: Boolean(req.body.hasInsulatedBox),
    });
    res.status(201).json({ vehicle });
  } catch (err) {
    next(err);
  }
});

router.delete('/bikes/:id', auth('fleet_owner'), async (req, res, next) => {
  try {
    const fleet = await requireFleet(req.user._id);
    const vehicle = await FleetVehicle.findOne({ _id: req.params.id, fleet: fleet._id });
    if (!vehicle) throw fail(404, 'NOT_FOUND', 'Bike not found.');
    if (vehicle.assignedRider) {
      if (
        await DeliveryRequest.exists({
          assignedRider: vehicle.assignedRider,
          status: { $in: ACTIVE_DELIVERY_STATUSES },
        })
      ) {
        throw fail(409, 'RIDER_ON_DELIVERY', 'Wait until the rider finishes their active delivery before deactivating this bike.');
      }
      await User.updateOne(
        { _id: vehicle.assignedRider, fleet: fleet._id },
        { $set: { fleetStatus: 'inactive', fleetVehicle: null, isAvailable: false } }
      );
      await Promise.all([
        Bid.updateMany(
          { rider: vehicle.assignedRider, status: 'pending' },
          { $set: { status: 'withdrawn' } }
        ),
        AuthSession.updateMany(
          { user: vehicle.assignedRider, revokedAt: null },
          { $set: { revokedAt: new Date() } }
        ),
        NotificationSubscription.deleteMany({ user: vehicle.assignedRider }),
      ]);
    }
    vehicle.assignedRider = null;
    vehicle.isActive = false;
    await vehicle.save();
    res.json({ vehicle });
  } catch (err) {
    next(err);
  }
});

router.post('/invitations', auth('fleet_owner'), async (req, res, next) => {
  try {
    const fleet = await requireFleet(req.user._id);
    const email = String(req.body.email || '').trim().toLowerCase();
    const name = String(req.body.name || '').trim();
    const phone = normalizePhone(req.body.phone);
    const vehicle = await FleetVehicle.findOne({
      _id: req.body.vehicleId,
      fleet: fleet._id,
      isActive: true,
      assignedRider: null,
    });
    if (!vehicle) throw fail(400, 'BIKE_UNAVAILABLE', 'Choose an active bike that is not already assigned.');
    if (!validEmail(email)) throw fail(400, 'BAD_EMAIL', 'Enter a valid rider email address.');
    if (name.length < 2 || phone.length < 10) {
      throw fail(400, 'BAD_RIDER', 'Enter the rider name and a valid phone number.');
    }
    if (await User.exists({ email })) {
      throw fail(409, 'EMAIL_TAKEN', 'That email already has an account. Invite a new rider email.');
    }
    const pending = await FleetInvitation.exists({
      fleet: fleet._id,
      vehicle: vehicle._id,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    });
    if (pending) throw fail(409, 'BIKE_INVITED', 'This bike already has a pending rider invitation.');

    const token = crypto.randomBytes(32).toString('hex');
    const invitation = await FleetInvitation.create({
      fleet: fleet._id,
      vehicle: vehicle._id,
      invitedBy: req.user._id,
      email,
      name,
      phone,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    const clientUrl = String(process.env.CLIENT_URL || '').split(',')[0].replace(/\/+$/, '');
    res.status(201).json({
      invitation: {
        _id: invitation._id,
        email,
        expiresAt: invitation.expiresAt,
        inviteUrl: `${clientUrl}/fleet/invitations/${token}`,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/riders/:id', auth('fleet_owner'), async (req, res, next) => {
  try {
    const fleet = await requireFleet(req.user._id);
    const rider = await User.findOne({ _id: req.params.id, fleet: fleet._id, role: 'rider' });
    if (!rider) throw fail(404, 'NOT_FOUND', 'Fleet rider not found.');
    const active = req.body.active !== false;
    if (active && rider.fleetStatus !== 'active') {
      throw fail(409, 'REACTIVATION_UNAVAILABLE', 'This deactivated rider account cannot be reactivated from this action.');
    }
    if (!active) {
      if (
        await DeliveryRequest.exists({
          assignedRider: rider._id,
          status: { $in: ACTIVE_DELIVERY_STATUSES },
        })
      ) {
        throw fail(409, 'RIDER_ON_DELIVERY', 'Wait until the rider finishes their active delivery before deactivating their access.');
      }
      if (rider.fleetVehicle) {
        await FleetVehicle.updateOne(
          { _id: rider.fleetVehicle, fleet: fleet._id },
          { $set: { assignedRider: null } }
        );
      }
      rider.fleetStatus = 'inactive';
      rider.fleetVehicle = null;
      rider.isAvailable = false;
    } else {
      rider.fleetStatus = 'active';
    }
    await rider.save();
    if (!active) {
      await Promise.all([
        Bid.updateMany({ rider: rider._id, status: 'pending' }, { $set: { status: 'withdrawn' } }),
        AuthSession.updateMany({ user: rider._id, revokedAt: null }, { $set: { revokedAt: new Date() } }),
        NotificationSubscription.deleteMany({ user: rider._id }),
      ]);
    }
    res.json({ rider: rider.toPublic() });
  } catch (err) {
    next(err);
  }
});

router.get('/invitations/:token', async (req, res, next) => {
  try {
    const invitation = await FleetInvitation.findOne({
      tokenHash: hashToken(req.params.token),
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .populate('fleet', 'name')
      .populate('vehicle', 'label registration vehicleType');
    if (!invitation) throw fail(404, 'INVITATION_EXPIRED', 'This invitation has expired or was already used.');
    res.json({
      invitation: {
        fleetName: invitation.fleet.name,
        riderName: invitation.name,
        email: invitation.email,
        vehicle: invitation.vehicle,
        expiresAt: invitation.expiresAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/invitations/:token/accept', async (req, res, next) => {
  let claimed;
  let rider;
  try {
    const tokenHash = hashToken(req.params.token);
    const invitation = await FleetInvitation.findOne({
      tokenHash,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    }).populate('vehicle');
    if (!invitation) throw fail(404, 'INVITATION_EXPIRED', 'This invitation has expired or was already used.');
    const password = String(req.body.password || '');
    if (password.length < 12) throw fail(400, 'WEAK_PASSWORD', 'Use a password of at least 12 characters.');
    if (await User.exists({ email: invitation.email })) {
      throw fail(409, 'EMAIL_TAKEN', 'That email already has an account. Contact the fleet owner.');
    }
    claimed = await FleetInvitation.findOneAndUpdate(
      { _id: invitation._id, acceptedAt: null, expiresAt: { $gt: new Date() } },
      { $set: { acceptedAt: new Date() } },
      { new: true }
    );
    if (!claimed) throw fail(409, 'INVITATION_USED', 'This invitation has already been used.');

    rider = await User.create({
      name: invitation.name,
      email: invitation.email,
      phone: invitation.phone,
      password: await bcrypt.hash(password, 12),
      role: 'rider',
      vehicleType: invitation.vehicle.vehicleType,
      carrierCapacityKg: invitation.vehicle.carrierCapacityKg,
      hasInsulatedBox: invitation.vehicle.hasInsulatedBox,
      fleet: invitation.fleet,
      fleetVehicle: invitation.vehicle._id,
      fleetStatus: 'active',
      isAvailable: false,
    });
    const assigned = await FleetVehicle.findOneAndUpdate(
      { _id: invitation.vehicle._id, fleet: invitation.fleet, isActive: true, assignedRider: null },
      { $set: { assignedRider: rider._id } },
      { new: true }
    );
    if (!assigned) throw fail(409, 'BIKE_UNAVAILABLE', 'That bike is no longer available.');

    const welcomeCredit = fees().signupBonus;
    if (welcomeCredit > 0) {
      await wallet.credit(rider._id, welcomeCredit, 'bonus', {
        description: 'Welcome credit — try a bid on us',
      });
    }
    const account = await wallet.ensureWallet(rider._id);
    const session = await authSessions.createSession(rider, signToken, req.get('user-agent'));
    const fleet = await Fleet.findById(invitation.fleet).select('owner');
    if (fleet) {
      await notifyUsers([fleet.owner], {
        type: 'fleet_rider_joined',
        title: 'Rider joined your fleet',
        body: `${rider.name} accepted the invitation and set up their rider account.`,
        url: '/fleet',
        data: { riderId: String(rider._id) },
      });
    }
    res.status(201).json({
      ...session,
      user: rider.toPublic(),
      wallet: { balance: account.balance, currency: account.currency },
      fees: fees(),
      payments: { paynow: paynow.isConfigured() },
    });
  } catch (err) {
    if (claimed) {
      try {
        if (rider) {
          await Promise.all([
            rollbackNewAccount(rider._id),
            FleetVehicle.updateOne(
              { _id: rider.fleetVehicle, assignedRider: rider._id },
              { $set: { assignedRider: null } }
            ),
          ]);
        }
        await FleetInvitation.updateOne({ _id: claimed._id }, { $set: { acceptedAt: null } });
      } catch (cleanupError) {
        console.error('Could not roll back a partially accepted rider invitation.', cleanupError);
      }
    }
    next(err);
  }
});

module.exports = router;
