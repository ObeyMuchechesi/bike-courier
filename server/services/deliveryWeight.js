const HIDDEN_WEIGHT_CATEGORIES = new Set(['food', 'medicine']);

const isWeightHidden = (category) => HIDDEN_WEIGHT_CATEGORIES.has(category);
const deliveryWeight = (category, requestedWeight) =>
  isWeightHidden(category) ? 1 : Number(requestedWeight);

module.exports = { deliveryWeight, isWeightHidden };
