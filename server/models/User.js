const mongoose = require('mongoose');

const riderVerificationSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['not_submitted', 'pending', 'verified', 'rejected'],
      default: 'not_submitted',
    },
    idNumber: { type: String, trim: true, maxlength: 60, select: false },
    vehicleRegistration: { type: String, trim: true, uppercase: true, maxlength: 30 },
    bikeDetails: { type: String, trim: true, maxlength: 120 },
    bikeFeatures: [{ type: String, trim: true, maxlength: 40 }],
    profilePhoto: { type: mongoose.Schema.Types.ObjectId, ref: 'Media' },
    bikePhoto: { type: mongoose.Schema.Types.ObjectId, ref: 'Media' },
    submittedAt: Date,
    reviewedAt: Date,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rejectionReason: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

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
    role: { type: String, enum: ['client', 'rider', 'fleet_owner', 'admin', 'superadmin'], required: true },
    phone: { type: String, trim: true },
    vehicleType: { type: String, enum: ['bicycle', 'scooter', 'motorcycle'] },
    carrierCapacityKg: { type: Number, min: 1, max: 10, default: 5 },
    hasInsulatedBox: { type: Boolean, default: false },
    hasPhoneMount: { type: Boolean, default: false },
    isAvailable: { type: Boolean, default: false },
    returnTripEnabled: { type: Boolean, default: false },
    location: { type: pointSchema, default: undefined },
    lastLocationUpdate: Date,
    rating: { type: Number, default: 5, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0 },
    totalDeliveries: { type: Number, default: 0 },
    totalBids: { type: Number, default: 0 },
    isBlocked: { type: Boolean, default: false },
    fleet: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet', index: true },
    fleetVehicle: { type: mongoose.Schema.Types.ObjectId, ref: 'FleetVehicle' },
    fleetStatus: { type: String, enum: ['active', 'inactive'], default: 'active' },
    riderVerification: { type: riderVerificationSchema, default: undefined },
    lastLoginAt: Date,
  },
  { timestamps: true }
);

userSchema.index({ location: '2dsphere' });
userSchema.index({ role: 1 }, { unique: true, partialFilterExpression: { role: 'superadmin' } });

userSchema.methods.toPublic = function toPublic() {
  const coords = this.location?.coordinates;
  const verification = this.riderVerification;
  const verifiedRider = this.role === 'rider' && verification?.status === 'verified';
  return {
    _id: this._id,
    name: this.name,
    email: this.email,
    role: this.role,
    phone: this.phone || '',
    vehicleType: this.vehicleType || null,
    carrierCapacityKg: this.carrierCapacityKg ?? 5,
    hasInsulatedBox: Boolean(this.hasInsulatedBox),
    hasPhoneMount: Boolean(this.hasPhoneMount),
    isAvailable: this.role === 'rider' ? Boolean(verifiedRider && this.isAvailable) : this.isAvailable,
    returnTripEnabled: Boolean(this.returnTripEnabled),
    isBlocked: this.isBlocked,
    rating: this.rating,
    ratingCount: this.ratingCount || 0,
    totalDeliveries: this.totalDeliveries,
    totalBids: this.totalBids,
    fleet: this.fleet || null,
    fleetVehicle: this.fleetVehicle || null,
    fleetStatus: this.fleetStatus || 'active',
    riderVerification:
      this.role === 'rider'
        ? {
            status: verification?.status || 'not_submitted',
            submittedAt: verification?.submittedAt || null,
            rejectionReason:
              verification?.status === 'rejected' ? verification.rejectionReason || '' : '',
            vehicleRegistration: verifiedRider ? verification.vehicleRegistration || '' : '',
            bikeDetails: verifiedRider ? verification.bikeDetails || '' : '',
            bikeFeatures: verifiedRider ? verification.bikeFeatures || [] : [],
            profilePhoto: verifiedRider ? verification.profilePhoto || null : null,
            bikePhoto: verifiedRider ? verification.bikePhoto || null : null,
          }
        : undefined,
    location: coords?.length === 2 ? { lat: coords[1], lng: coords[0] } : null,
    lastLocationUpdate: this.lastLocationUpdate || null,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('User', userSchema);
