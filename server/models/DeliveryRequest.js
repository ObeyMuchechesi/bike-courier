const mongoose = require('mongoose');
const { otpFor } = require('../services/otp');
const { isWeightHidden } = require('../services/deliveryWeight');

const MAX_WEIGHT_KG = 10;

const stoppedSchema = new mongoose.Schema(
  {
    address: { type: String, required: true, trim: true },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (value) => Array.isArray(value) && value.length === 2,
        message: 'Pickup and dropoff need [longitude, latitude].',
      },
    },
    contactName: String,
    contactPhone: String,
  },
  { _id: false }
);

const dimensionsSchema = new mongoose.Schema(
  {
    lengthCm: { type: Number, min: 1, max: 200 },
    widthCm: { type: Number, min: 1, max: 200 },
    heightCm: { type: Number, min: 1, max: 200 },
  },
  { _id: false }
);

const deliveryRequestSchema = new mongoose.Schema(
  {
    client: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 1000 },
    parcelCategory: {
      type: String,
      enum: ['document', 'small_parcel', 'food', 'medicine', 'fragile', 'electronics'],
      required: true,
    },
    urgency: { type: String, enum: ['standard', 'urgent', 'express'], default: 'standard' },
    startingFare: { type: Number, min: 0.01 },
    foodOrderMode: { type: String, enum: ['ready_pickup', 'rider_purchase'], default: 'ready_pickup' },
    foodOutletName: { type: String, trim: true, maxlength: 120 },
    foodItems: { type: String, trim: true, maxlength: 1000 },
    weightKg: { type: Number, required: true, min: 0.1, max: MAX_WEIGHT_KG },
    dimensions: { type: dimensionsSchema, default: undefined },
    isFragile: { type: Boolean, default: false },
    requiresInsulatedBag: { type: Boolean, default: false },
    pickup: { type: stoppedSchema, required: true },
    dropoff: { type: stoppedSchema, required: true },
    distanceKm: { type: Number, min: 0 },
    estimatedMinutes: { type: Number, min: 0 },
    distanceSource: { type: String, enum: ['osrm', 'estimate', 'none'], default: 'estimate' },
    offeredAmount: { type: Number, min: 0 },
    finalAmount: { type: Number, min: 0 },
    status: {
      type: String,
      enum: ['bidding', 'expired', 'assigned', 'picked_up', 'in_transit', 'delivered', 'cancelled'],
      default: 'bidding',
      index: true,
    },
    biddingEndsAt: Date,
    expiredAt: Date,
    assignedRider: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    assignedFleet: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet', index: true },
    assignedVehicle: { type: mongoose.Schema.Types.ObjectId, ref: 'FleetVehicle' },
    acceptedBid: { type: mongoose.Schema.Types.ObjectId, ref: 'Bid' },
    bidCount: { type: Number, default: 0 },
    pickupPhoto: { type: mongoose.Schema.Types.ObjectId, ref: 'Media' },
    dropoffPhoto: { type: mongoose.Schema.Types.ObjectId, ref: 'Media' },
    otpIssuedAt: Date,
    otpConfirmedAt: Date,
    otpAttempts: { type: Number, default: 0 },
    otpLockedUntil: Date,
    lastRiderLocation: {
      type: new mongoose.Schema(
        {
          coordinates: { type: [Number] },
          accuracyMeters: { type: Number, min: 0, max: 100000 },
          at: Date,
        },
        { _id: false }
      ),
      default: undefined,
    },
    rating: {
      type: new mongoose.Schema(
        { score: { type: Number, min: 1, max: 5 }, comment: { type: String, maxlength: 300 }, ratedAt: Date },
        { _id: false }
      ),
      default: undefined,
    },
    clientRating: {
      type: new mongoose.Schema(
        { score: { type: Number, min: 1, max: 5 }, comment: { type: String, maxlength: 300 }, ratedAt: Date },
        { _id: false }
      ),
      default: undefined,
    },
    commissionCharged: { type: Number, default: 0 },
    deliveredAt: Date,
    cancelledAt: Date,
  },
  { timestamps: true }
);

deliveryRequestSchema.index({ 'pickup.coordinates': '2dsphere' });

/** Last meaningful part, e.g. "12 Samora Machel Ave, Harare CBD, Zimbabwe" -> "Harare CBD". */
const areaOf = (address = '') => {
  const parts = String(address)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length > 2 && /^(zimbabwe|zambia|mozambique|south africa|botswana|malawi)$/i.test(parts[parts.length - 1])) {
    return parts[parts.length - 2];
  }
  return parts.length > 1 ? parts[parts.length - 1] : parts[0] || 'Unknown area';
};

const dimensionsLabel = (dims) => {
  if (!dims) return '';
  const { lengthCm, widthCm, heightCm } = dims;
  if (!lengthCm && !widthCm && !heightCm) return '';
  return [lengthCm, widthCm, heightCm].map((part) => part ?? '—').join(' × ') + ' cm';
};

/** Public view. Precise addresses stay hidden until the rider spends an unlock. */
deliveryRequestSchema.methods.toPublic = function toPublic({ unlocked = false, viewer } = {}) {
  const viewerId = viewer?._id ? String(viewer._id) : null;
  const isOwner = viewerId && String(this.client?._id || this.client) === viewerId;
  const assignedId = this.assignedRider?._id || this.assignedRider;
  const isAssigned = viewerId && assignedId && String(assignedId) === viewerId;
  const seeAll = unlocked || isOwner || Boolean(isAssigned);
  const canSeeContacts = Boolean(isOwner || isAssigned);
  const weightIsMeasured = !isWeightHidden(this.parcelCategory);
  const stop = (value) =>
    seeAll
      ? {
          address: value.address,
          coordinates: value.coordinates,
          contactName: canSeeContacts ? value.contactName || '' : '',
          contactPhone: canSeeContacts ? value.contactPhone || '' : '',
        }
      : { area: areaOf(value.address) };

  const liveStates = ['assigned', 'picked_up', 'in_transit'];
  const showTracking =
    liveStates.includes(this.status) &&
    this.lastRiderLocation?.coordinates?.length === 2 &&
    (isOwner || isAssigned);
  const coords = this.lastRiderLocation?.coordinates;

  return {
    _id: this._id,
    title: this.title,
    description: this.description || '',
    parcelCategory: this.parcelCategory || null,
    urgency: this.urgency || 'standard',
    startingFare: this.startingFare ?? this.offeredAmount ?? null,
    foodOrderMode: this.foodOrderMode || 'ready_pickup',
    foodOutletName: seeAll ? this.foodOutletName || '' : '',
    foodItems: this.foodItems || '',
    weightKg: weightIsMeasured ? this.weightKg ?? null : null,
    dimensions: this.dimensions
      ? {
          lengthCm: this.dimensions.lengthCm ?? null,
          widthCm: this.dimensions.widthCm ?? null,
          heightCm: this.dimensions.heightCm ?? null,
        }
      : null,
    dimensionsLabel: dimensionsLabel(this.dimensions),
    isFragile: Boolean(this.isFragile),
    requiresInsulatedBag: Boolean(this.requiresInsulatedBag),
    pickup: stop(this.pickup),
    dropoff: stop(this.dropoff),
    distanceKm: this.distanceKm ?? null,
    estimatedMinutes: this.estimatedMinutes ?? null,
    distanceSource: this.distanceSource || 'estimate',
    offeredAmount: this.offeredAmount ?? null,
    finalAmount: this.finalAmount ?? null,
    status: this.status,
    biddingEndsAt: this.biddingEndsAt || null,
    expiredAt: this.expiredAt || null,
    bidCount: this.bidCount || 0,
    unlocked: seeAll,
    assignedRider: this.assignedRider?._id
      ? {
          _id: this.assignedRider._id,
          name: this.assignedRider.name,
          phone: canSeeContacts ? this.assignedRider.phone || '' : '',
          vehicleType: this.assignedRider.vehicleType || null,
          rating: this.assignedRider.rating,
          totalDeliveries: this.assignedRider.totalDeliveries,
          verified: this.assignedRider.riderVerification?.status === 'verified',
          profilePhoto:
            this.assignedRider.riderVerification?.status === 'verified'
              ? this.assignedRider.riderVerification.profilePhoto || null
              : null,
          vehicleRegistration:
            this.assignedRider.riderVerification?.status === 'verified'
              ? this.assignedRider.riderVerification.vehicleRegistration || ''
              : '',
          bikeFeatures:
            this.assignedRider.riderVerification?.status === 'verified'
              ? this.assignedRider.riderVerification.bikeFeatures || []
              : [],
        }
      : this.assignedRider || null,
    acceptedBid: this.acceptedBid || null,
    client: this.client?._id
      ? {
          _id: this.client._id,
          name: this.client.name,
          rating: this.client.rating,
          phone: canSeeContacts ? this.client.phone || '' : '',
        }
      : this.client || null,
    pickupPhoto: this.pickupPhoto || null,
    dropoffPhoto: this.dropoffPhoto || null,
    otp: isOwner && liveStates.includes(this.status) ? otpFor(this._id) : null,
    tracking: showTracking
      ? {
          lat: coords[1],
          lng: coords[0],
          accuracyMeters: this.lastRiderLocation.accuracyMeters ?? null,
          at: this.lastRiderLocation.at || null,
        }
      : null,
    rating: this.rating?.score
      ? { score: this.rating.score, comment: this.rating.comment || '', ratedAt: this.rating.ratedAt }
      : null,
    clientRating: this.clientRating?.score
      ? {
          score: this.clientRating.score,
          comment: this.clientRating.comment || '',
          ratedAt: this.clientRating.ratedAt,
        }
      : null,
    commissionCharged: isOwner || isAssigned ? this.commissionCharged || 0 : undefined,
    deliveredAt: this.deliveredAt || null,
    createdAt: this.createdAt,
  };
};

deliveryRequestSchema.statics.areaOf = areaOf;
deliveryRequestSchema.statics.MAX_WEIGHT_KG = MAX_WEIGHT_KG;

module.exports = mongoose.model('DeliveryRequest', deliveryRequestSchema);
