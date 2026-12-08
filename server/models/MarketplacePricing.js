const mongoose = require('mongoose');
const { DEFAULT_PRICING } = require('../services/pricing');

const bandSchema = new mongoose.Schema(
  {
    maxKm: { type: Number, required: true, min: 1, max: 30 },
    amount: { type: Number, required: true, min: 0.01, max: 10000 },
  },
  { _id: false }
);

const urgencySchema = new mongoose.Schema(
  {
    standard: { type: Number, default: 0, min: 0, max: 500 },
    urgent: { type: Number, default: 25, min: 0, max: 500 },
    express: { type: Number, default: 50, min: 0, max: 500 },
  },
  { _id: false }
);

const marketplacePricingSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    fareBands: { type: [bandSchema], default: () => DEFAULT_PRICING.fareBands },
    over30KmPerKm: { type: Number, default: DEFAULT_PRICING.over30KmPerKm, min: 0, max: 10000 },
    urgencySurcharges: { type: urgencySchema, default: () => DEFAULT_PRICING.urgencySurcharges },
  },
  { timestamps: true }
);

module.exports = mongoose.model('MarketplacePricing', marketplacePricingSchema);
