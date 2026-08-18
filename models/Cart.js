const mongoose = require('mongoose');

const cartItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  variationId: { type: Number }, // From product.variations.id
  storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true },
  quantity: { type: Number, required: true, min: 1 },
  price: { type: Number, required: true, min: 0 }, 
  note: { type: String, trim: true },
 // ── NEW ──
  deliveryMethod: { 
    type: String, 
    enum: ['standard', 'waybill', 'pickup', null], 
    default: null 
  },
   pickupState: { type: String, default: null },
  addOns: [{  
    name: String,
    price: Number,
    quantity: Number
  }]
});

const cartSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  items: [cartItemSchema],
  total: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Cart', cartSchema);
