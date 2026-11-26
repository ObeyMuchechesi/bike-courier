const mongoose = require('mongoose');

// One row per rider per job: a rider is charged the unlock fee at most once.
const unlockSchema = new mongoose.Schema(
  {
    deliveryRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryRequest',
      required: true,
      index: true,
    },
    rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fee: { type: Number, default: 0 },
  },
  { timestamps: true }
);

unlockSchema.index({ deliveryRequest: 1, rider: 1 }, { unique: true });

module.exports = mongoose.model('Unlock', unlockSchema);
