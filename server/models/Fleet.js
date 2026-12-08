const mongoose = require('mongoose');

const fleetSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    contactPhone: { type: String, trim: true, maxlength: 40 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Fleet', fleetSchema);
