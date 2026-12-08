const AuthSession = require('../models/AuthSession');
const Fleet = require('../models/Fleet');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');

const rollbackNewAccount = async (userId) =>
  Promise.all([
    AuthSession.deleteMany({ user: userId }),
    Fleet.deleteOne({ owner: userId }),
    WalletTransaction.deleteMany({ user: userId }),
    Wallet.deleteOne({ user: userId }),
    User.deleteOne({ _id: userId }),
  ]);

module.exports = { rollbackNewAccount };
