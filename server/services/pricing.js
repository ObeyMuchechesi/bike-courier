const { round2 } = require('./money');

const CATEGORIES = ['document', 'small_parcel', 'food', 'medicine', 'fragile', 'electronics'];

const CATEGORY_LABELS = {
  document: 'Document',
  small_parcel: 'Small parcel',
  food: 'Food',
  medicine: 'Medicine',
  fragile: 'Fragile item',
  electronics: 'Electronics',
};

const DEFAULT_PRICING = {
  fareBands: [
    { maxKm: 3, amount: 3 },
    { maxKm: 5, amount: 4 },
    { maxKm: 10, amount: 5 },
    { maxKm: 15, amount: 8 },
    { maxKm: 20, amount: 10 },
    { maxKm: 25, amount: 13 },
    { maxKm: 30, amount: 15 },
  ],
  over30KmPerKm: 1,
  urgencySurcharges: { standard: 0, urgent: 25, express: 50 },
};

const calculateFare = (distanceKm, urgency = 'standard', pricing = DEFAULT_PRICING) => {
  const distance = Math.max(0, Number(distanceKm) || 0);
  const bands = pricing.fareBands;
  const finalBand = bands[bands.length - 1];
  const band = bands.find((item) => distance <= item.maxKm);
  const baseFare = band
    ? Number(band.amount)
    : Number(finalBand.amount) + Math.ceil(distance - finalBand.maxKm) * Number(pricing.over30KmPerKm);
  const surchargePercent = Number(pricing.urgencySurcharges[urgency] ?? 0);

  return {
    baseFare: round2(baseFare),
    surchargePercent,
    startingFare: round2(baseFare * (1 + surchargePercent / 100)),
  };
};

const validatePricing = (value) => {
  const invalid = () =>
    Object.assign(new Error('Enter valid fare amounts and urgency percentages.'), {
      status: 400,
      code: 'BAD_PRICING',
    });
  if (!value || !Array.isArray(value.fareBands) || value.fareBands.length !== DEFAULT_PRICING.fareBands.length) {
    throw invalid();
  }

  const fareBands = value.fareBands.map((band, index) => {
    const expectedMaxKm = DEFAULT_PRICING.fareBands[index].maxKm;
    const amount = Number(band?.amount);
    if (Number(band?.maxKm) !== expectedMaxKm || !Number.isFinite(amount) || amount <= 0 || amount > 10000) {
      throw invalid();
    }
    return { maxKm: expectedMaxKm, amount: round2(amount) };
  });

  const over30KmPerKm = Number(value.over30KmPerKm);
  const urgencySurcharges = {};
  for (const level of ['standard', 'urgent', 'express']) {
    const amount = Number(value.urgencySurcharges?.[level]);
    if (!Number.isFinite(amount) || amount < 0 || amount > 500) throw invalid();
    urgencySurcharges[level] = round2(amount);
  }
  if (!Number.isFinite(over30KmPerKm) || over30KmPerKm < 0 || over30KmPerKm > 10000) {
    throw invalid();
  }
  return { fareBands, over30KmPerKm: round2(over30KmPerKm), urgencySurcharges };
};

module.exports = {
  CATEGORIES,
  CATEGORY_LABELS,
  DEFAULT_PRICING,
  calculateFare,
  validatePricing,
};
