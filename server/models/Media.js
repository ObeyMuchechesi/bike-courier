const mongoose = require('mongoose');

/** Delivery photos are stored inline (base64) because serverless has no disk. */
const mediaSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    delivery: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryRequest', index: true },
    kind: {
      type: String,
      enum: ['pickup', 'dropoff', 'rider_photo', 'bike_photo'],
      required: true,
    },
    mime: { type: String, required: true },
    bytes: { type: Number, required: true },
    data: { type: String, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Media', mediaSchema);
