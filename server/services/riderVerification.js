const isVerifiedRider = (user) =>
  user?.role === 'rider' && user.riderVerification?.status === 'verified';

module.exports = { isVerifiedRider };
