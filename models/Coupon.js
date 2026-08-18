// models/Coupon.js
const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true },
  type: { type: String, enum: ['percent', 'fixed'], required: true },
  discount: { type: Number, required: true },
  maxUses: { type: Number, default: 0 }, // 0 = unlimited
  usedCount: { type: Number, default: 0 },
  minOrderAmount: { type: Number, default: 0 },
  expiresAt: { type: Date },
  applicableTo: { 
  type: String, 
  enum: ['all', 'stores', 'order'], 
  default: 'stores' 
  },
  storeIds: [{                        
  type: mongoose.Schema.Types.ObjectId, 
  ref: 'Store' 
  }],
  storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store' },
  orderId: { type: String }, // For one-time order coupon
  oneTimePerOrder: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  usedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });

module.exports = mongoose.model('Coupon', couponSchema);