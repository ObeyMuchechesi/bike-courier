const number = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

/** Wallet economics, read per request so env changes need no redeploy of code. */
const fees = () => ({
  bid: number(process.env.BID_FEE, 0.05),
  unlock: number(process.env.UNLOCK_FEE, 0.25),
  signupBonus: number(process.env.SIGNUP_BONUS, 1),
  commissionRate: Math.min(0.5, number(process.env.COMMISSION_RATE, 0.12)),
  freeBids: Math.floor(number(process.env.FREE_BIDS, 20)),
  biddingWindowMinutes: Math.max(5, number(process.env.BIDDING_WINDOW_MINUTES, 60)),
  defaultRadiusKm: Math.max(1, number(process.env.DEFAULT_RADIUS_KM, 8)),
  currency: process.env.CURRENCY || 'USD',
});

module.exports = { fees };
