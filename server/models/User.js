const mongoose = require('mongoose');

const pointSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: {
      type: [Number],
      validate: {
        validator: (value) => !value || value.length === 2,
        message: 'Coordinates must be [longitude, latitude].',
      },
    },
    updatedAt: Date,
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ['client', 'rider', 'admin'], required: true },
    phone: { type: String, trim: true },
    vehicleType: { type: String, enum: ['bike', 'scooter', 'bicycle'] },
    isAvailable: { type: Boolean, default: false },
    location: { type: pointSchema, default: undefined },
    rating: { type: Number, default: 5, min: 0, max: 5 },
    totalDeliveries: { type: Number, default: 0 },
    totalBids: { type: Number, default: 0 },
    isBlocked: { type: Boolean, default: false },
    lastLoginAt: Date,
  },
  { timestamps: true }
);

userSchema.index({ location: '2dsphere' });

userSchema.methods.toPublic = function toPublic() {
  const coords = this.location?.coordinates;
  return {
    _id: this._id,
    name: this.name,
    email: this.email,
    role: this.role,
    phone: this.phone || '',
    vehicleType: this.vehicleType || null,
    isAvailable: this.isAvailable,
    isBlocked: this.isBlocked,
    rating: this.rating,
    totalDeliveries: this.totalDeliveries,
    totalBids: this.totalBids,
    location: coords?.length === 2 ? { lat: coords[1], lng: coords[0] } : null,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('User', userSchema);
