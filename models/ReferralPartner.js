const mongoose = require('mongoose');

const referralPartnerSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true }, // e.g. "Mrs Helen Trade Zone"
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true }, // e.g. "mcb-group"
  commissionRate: { type: Number, required: true, min: 0, max: 100 }, // e.g. 30 (%)
  
  // Owner of this referral channel (a user account)
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  
  // Stats
  totalMembers: { type: Number, default: 0 },
  totalEarned: { type: Number, default: 0 },
  availableBalance: { type: Number, default: 0 },
  totalWithdrawn: { type: Number, default: 0 },
  
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },

  // ← NEW: Bank details saved once
  bankDetails: {
    accountName: { type: String, default: null },
    accountNumber: { type: String, default: null },
    bankName: { type: String, default: null },
  },

  // ← NEW: Pending withdrawal requests (cleared when paid)
  pendingWithdrawals: [{
    amount: { type: Number, required: true },
    requestedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['pending', 'paid'], default: 'pending' },
    paidAt: { type: Date, default: null },
  }],

  transactions: [{
    type: { type: String, enum: ['credit', 'withdrawal'], required: true },
    amount: { type: Number, required: true },
    description: { type: String },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    memberId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now }
  }]
});

module.exports = mongoose.model('ReferralPartner', referralPartnerSchema);