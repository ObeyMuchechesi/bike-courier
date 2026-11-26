const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    reference: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: { type: String, enum: ['wallet_topup'], default: 'wallet_topup' },
    amount: { type: Number, required: true, min: 0.01 },
    currency: { type: String, default: 'USD' },
    method: { type: String, enum: ['ecocash', 'onemoney', 'web'], default: 'web' },
    phone: String,
    status: {
      type: String,
      enum: ['pending', 'paid', 'cancelled', 'failed'],
      default: 'pending',
      index: true,
    },
    pollUrl: String,
    browserUrl: String,
    instructions: String,
    paynowReference: String,
    notes: String,
    paidAt: Date,
  },
  { timestamps: true }
);

paymentSchema.methods.toPublic = function toPublic() {
  return {
    _id: this._id,
    reference: this.reference,
    amount: this.amount,
    currency: this.currency,
    method: this.method,
    status: this.status,
    instructions: this.status === 'pending' ? this.instructions : undefined,
    browserUrl: this.status === 'pending' ? this.browserUrl : undefined,
    createdAt: this.createdAt,
    paidAt: this.paidAt,
    notes: this.status === 'failed' ? this.notes : undefined,
  };
};

module.exports = mongoose.model('Payment', paymentSchema);
