const mongoose = require('mongoose');

const bidSchema = new mongoose.Schema(
  {
    deliveryRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryRequest',
      required: true,
      index: true,
    },
    rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true, min: 0.01 },
    etaMinutes: { type: Number, min: 1, max: 600 },
    message: { type: String, trim: true, maxlength: 400 },
    presentedAt: { type: Date, default: null },
    viewedCount: { type: Number, default: 0, min: 0 },
    reshowCount: { type: Number, default: 0, min: 0, max: 1 },
    requeuedAt: { type: Date, default: null },
    skipped: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'withdrawn'],
      default: 'pending',
    },
  },
  { timestamps: true }
);

// One bid per rider per job: also stops double-charging the bid fee.
bidSchema.index({ deliveryRequest: 1, rider: 1 }, { unique: true });
bidSchema.index({ deliveryRequest: 1, status: 1, createdAt: 1 });

bidSchema.methods.toPublic = function toPublic() {
  const rider = this.rider;
  return {
    _id: this._id,
    deliveryRequest: this.deliveryRequest,
    amount: this.amount,
    etaMinutes: this.etaMinutes ?? null,
    message: this.message || '',
    status: this.status,
    presentedAt: this.presentedAt || null,
    viewedCount: this.viewedCount || 0,
    reshowCount: this.reshowCount || 0,
    requeuedAt: this.requeuedAt || null,
    skipped: Boolean(this.skipped),
    rider: rider?._id
      ? {
          _id: rider._id,
          name: rider.name,
          rating: rider.rating,
          ratingCount: rider.ratingCount || 0,
          totalDeliveries: rider.totalDeliveries,
          vehicleType: rider.vehicleType,
          carrierCapacityKg: rider.carrierCapacityKg ?? null,
          hasInsulatedBox: Boolean(rider.hasInsulatedBox),
          phone: '',
          verified: rider.riderVerification?.status === 'verified',
          profilePhoto:
            rider.riderVerification?.status === 'verified'
              ? rider.riderVerification.profilePhoto || null
              : null,
          bikePhoto:
            rider.riderVerification?.status === 'verified'
              ? rider.riderVerification.bikePhoto || null
              : null,
          vehicleRegistration:
            rider.riderVerification?.status === 'verified'
              ? rider.riderVerification.vehicleRegistration || ''
              : '',
          bikeFeatures:
            rider.riderVerification?.status === 'verified'
              ? rider.riderVerification.bikeFeatures || []
              : [],
        }
      : rider,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('Bid', bidSchema);
