const mongoose = require('mongoose');

const fleetVehicleSchema = new mongoose.Schema(
  {
    fleet: { type: mongoose.Schema.Types.ObjectId, ref: 'Fleet', required: true, index: true },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    registration: { type: String, trim: true, uppercase: true, maxlength: 30 },
    vehicleType: { type: String, enum: ['bicycle', 'scooter', 'motorcycle'], default: 'motorcycle' },
    carrierCapacityKg: { type: Number, min: 1, max: 10, default: 5 },
    hasInsulatedBox: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    assignedRider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('FleetVehicle', fleetVehicleSchema);
