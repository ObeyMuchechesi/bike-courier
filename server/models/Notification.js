const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, required: true, maxlength: 60 },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, required: true, maxlength: 400 },
    url: { type: String, default: '/' },
    data: { type: mongoose.Schema.Types.Mixed, default: undefined },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ user: 1, createdAt: -1 });

notificationSchema.methods.toPublic = function toPublic() {
  return {
    _id: this._id,
    type: this.type,
    title: this.title,
    body: this.body,
    url: this.url,
    data: this.data || {},
    readAt: this.readAt || null,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('Notification', notificationSchema);
