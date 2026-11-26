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
    message: { type: String, trim: true, maxlength: 400 },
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

bidSchema.methods.toPublic = function toPublic() {
  const rider = this.rider;
  return {
    _id: this._id,
    deliveryRequest: this.deliveryRequest,
    amount: this.amount,
    message: this.message || '',
    status: this.status,
    rider: rider?._id
      ? {
          _id: rider._id,
          name: rider.name,
          rating: rider.rating,
          totalDeliveries: rider.totalDeliveries,
          vehicleType: rider.vehicleType,
          phone: rider.phone || '',
        }
      : rider,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('Bid', bidSchema);
