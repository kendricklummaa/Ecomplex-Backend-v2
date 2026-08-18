// models/Invoice.js
const mongoose = require('mongoose');

const invoiceSchema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  buyerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },  // NEW: Direct ref to buyer
  storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: false },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },  // Optional link to product
  itemCost: { type: Number, required: true, min: 0 },
  itemName: {
    type: String,
    required: true,
    trim: true,
  },
productId: {
  type: mongoose.Schema.Types.ObjectId,
  refPath: 'productModel',
  default: null
},
productModel: {
  type: String,
  enum: ['Product', 'FactoryProduct'],
  default: null
},
storeType: {
  type: String,
  enum: ['normal', 'factory'],
  required: false
},
  quantity: {
    type: Number,
    required: true,
    min: 1,
    default: 1,
  },
  estDelivery: {
    type: String,
    required: false,
    trim: true,
  },
  selectedDeliveryState: {
    type: String,
    required: false,
    trim: true,
  },
  deliveryCost: { type: Number, required: true, min: 0 },
  total: { type: Number, required: true, min: 0 },
  note: { type: String, trim: true },
  status: { type: String, enum: ['created', 'paid', 'expired'], default: 'created' },
  isSeenByBuyer: { type: Boolean, default: false },
  chatId: { type: mongoose.Schema.Types.ObjectId, ref: 'Chat', default: null },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date },  
});

module.exports = mongoose.model('Invoice', invoiceSchema);