const mongoose = require('mongoose');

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

const deliveryRequestSchema = new mongoose.Schema(
  {
    client: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 1000 },
    weight: { type: String, trim: true },
    dimensions: { type: String, trim: true },
    pickup: { type: stoppedSchema, required: true },
    dropoff: { type: stoppedSchema, required: true },
    distanceKm: { type: Number, min: 0 },
    offeredAmount: { type: Number, min: 0 },
    status: {
      type: String,
      enum: ['bidding', 'assigned', 'in_transit', 'delivered', 'cancelled'],
      default: 'bidding',
      index: true,
    },
    biddingEndsAt: { type: Date, required: true },
    assignedRider: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    acceptedBid: { type: mongoose.Schema.Types.ObjectId, ref: 'Bid' },
    bidCount: { type: Number, default: 0 },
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

/** Public view. Precise addresses stay hidden until the rider spends an unlock. */
deliveryRequestSchema.methods.toPublic = function toPublic({ unlocked = false, viewer } = {}) {
  const isOwner = viewer && String(viewer._id) === String(this.client?._id || this.client);
  const seeAll = unlocked || isOwner;
  const stop = (value) =>
    seeAll
      ? {
          address: value.address,
          coordinates: value.coordinates,
          contactName: value.contactName || '',
          contactPhone: value.contactPhone || '',
        }
      : { area: areaOf(value.address) };

  return {
    _id: this._id,
    title: this.title,
    description: this.description || '',
    weight: this.weight || '',
    dimensions: this.dimensions || '',
    pickup: stop(this.pickup),
    dropoff: stop(this.dropoff),
    distanceKm: this.distanceKm ?? null,
    offeredAmount: this.offeredAmount ?? null,
    status: this.status,
    biddingEndsAt: this.biddingEndsAt,
    bidCount: this.bidCount || 0,
    unlocked: seeAll,
    assignedRider: this.assignedRider?._id
      ? {
          _id: this.assignedRider._id,
          name: this.assignedRider.name,
          phone: seeAll ? this.assignedRider.phone || '' : '',
          vehicleType: this.assignedRider.vehicleType || null,
          rating: this.assignedRider.rating,
        }
      : this.assignedRider || null,
    acceptedBid: this.acceptedBid || null,
    client: this.client?._id
      ? {
          _id: this.client._id,
          name: this.client.name,
          rating: this.client.rating,
          phone: seeAll ? this.client.phone || '' : '',
        }
      : this.client || null,
    deliveredAt: this.deliveredAt || null,
    createdAt: this.createdAt,
  };
};

deliveryRequestSchema.statics.areaOf = areaOf;

module.exports = mongoose.model('DeliveryRequest', deliveryRequestSchema);
