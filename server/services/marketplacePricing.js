const MarketplacePricing = require('../models/MarketplacePricing');
const { DEFAULT_PRICING, validatePricing } = require('./pricing');

const publicPricing = (document) => ({
  fareBands: document.fareBands.map((band) => ({
    maxKm: band.maxKm,
    amount: band.amount,
  })),
  over30KmPerKm: document.over30KmPerKm,
  urgencySurcharges: {
    standard: document.urgencySurcharges.standard,
    urgent: document.urgencySurcharges.urgent,
    express: document.urgencySurcharges.express,
  },
});

const getPricing = async () => {
  const document = await MarketplacePricing.findOneAndUpdate(
    { key: 'default' },
    { $setOnInsert: { key: 'default', ...DEFAULT_PRICING } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  return publicPricing(document);
};

const updatePricing = async (value) => {
  const pricing = validatePricing(value);
  const document = await MarketplacePricing.findOneAndUpdate(
    { key: 'default' },
    { $set: pricing, $setOnInsert: { key: 'default' } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  return publicPricing(document);
};

module.exports = { getPricing, updatePricing };
