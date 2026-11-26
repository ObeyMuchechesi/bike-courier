const mongoose = require('mongoose');

const safetyEventSchema = new mongoose.Schema(
  {
    rider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    delivery: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryRequest' },
    location: {
      type: [Number],
      validate: {
        validator: (value) => !value || value.length === 0 || value.length === 2,
        message: 'Location must be [longitude, latitude].',
      },
    },
    note: { type: String, maxlength: 300 },
    status: { type: String, enum: ['open', 'handled'], default: 'open', index: true },
    handledAt: Date,
    handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

safetyEventSchema.methods.toPublic = function toPublic() {
  const coords = this.location;
  const rider = this.rider;
  const delivery = this.delivery;

  return {
    _id: this._id,
    at: this.createdAt,
    status: this.status,
    note: this.note || '',
    location: coords?.length === 2 ? { lat: coords[1], lng: coords[0] } : null,
    rider: rider?.name
      ? { _id: rider._id, name: rider.name, phone: rider.phone || '' }
      : rider?._id || null,
    delivery: delivery?.title
      ? { _id: delivery._id, title: delivery.title, status: delivery.status }
      : delivery?._id || null,
    handledAt: this.handledAt || null,
  };
};

module.exports = mongoose.model('SafetyEvent', safetyEventSchema);
