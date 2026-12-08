const mongoose = require('mongoose');

const walletTransactionSchema = new mongoose.Schema(
  {
    wallet: { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amount: { type: Number, required: true },
    type: {
      type: String,
      enum: ['topup', 'bid_fee', 'unlock_fee', 'refund', 'bonus', 'commission', 'adjustment'],
      required: true,
    },
    balanceAfter: Number,
    reference: { type: String },
    provider: { type: String, enum: ['paynow', 'system', 'admin'], default: 'system' },
    description: String,
  },
  { timestamps: true }
);

walletTransactionSchema.index(
  { provider: 1, type: 1, reference: 1 },
  {
    unique: true,
    partialFilterExpression: { provider: 'paynow', type: 'topup', reference: { $type: 'string' } },
  }
);

walletTransactionSchema.methods.toPublic = function toPublic() {
  return {
    _id: this._id,
    amount: this.amount,
    type: this.type,
    balanceAfter: this.balanceAfter,
    reference: this.reference,
    provider: this.provider,
    description: this.description,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('WalletTransaction', walletTransactionSchema);
