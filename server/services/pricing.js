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

const BASE_FARE = {
  document: 1.5,
  small_parcel: 2,
  food: 2,
  medicine: 2.5,
  fragile: 3,
  electronics: 3.5,
};

/** Suggested client budget so bike deliveries stop being underpriced. */
const suggestedFare = (distanceKm, category = 'small_parcel') => {
  const km = Math.max(0, Number(distanceKm) || 0);
  const base = BASE_FARE[category] ?? BASE_FARE.small_parcel;
  const recommended = round2(base + km * 0.65);
  return {
    min: round2(Math.max(1, base + km * 0.45)),
    recommended,
    max: round2(base + km * 0.9 + 0.5),
  };
};

/** Rider-facing Zimbabwe fare guide; advisory only, not a bidding constraint. */
const riderGuideFare = (distanceKm) => {
  const km = Math.max(0, Number(distanceKm) || 0);
  return round2(2 + km * 0.5);
};

module.exports = { CATEGORIES, CATEGORY_LABELS, suggestedFare, riderGuideFare };
