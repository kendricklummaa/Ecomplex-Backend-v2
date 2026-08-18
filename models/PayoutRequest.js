const mongoose = require('mongoose');

const payoutRequestSchema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true },
  clientRequestId: { type: String, default: null },
  amount: { type: Number, required: true, min: 0 },
  bankDetails: {
    bank: { type: String, required: true },
    accountNumber: { type: String, required: true },
    accountName: { type: String, required: true },
  },
  status: { type: String, enum: ['pending', 'completed', 'failed'], default: 'pending' },
  orderIds: [{ type: String }], // Associated order IDs
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

payoutRequestSchema.index({ clientRequestId: 1 }, { unique: true, sparse: true });
payoutRequestSchema.index({ vendorId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('PayoutRequest', payoutRequestSchema);
