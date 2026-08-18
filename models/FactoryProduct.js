const mongoose = require('mongoose');

const factoryProductSchema = new mongoose.Schema({
  name:              { type: String, required: true, trim: true },
  description:       { type: String, required: true }, // big flexible text
  galleryImages:     [{ type: String }],
  stockQuantity:     { type: Number, min: 0 },          // optional
  minOrderQuantity:  { type: Number, min: 1 },          // optional
  factoryStore:      { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryStore', required: true },
  status:            { type: String, enum: ['active', 'inactive'], default: 'active' },
  totalSold:         { type: Number, default: 0 },
  views:             { type: Number, default: 0 },
   fakeSold: {
    type: Number,
    default: 0,
    min: 0
  },
   reviews: [{
    buyerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    buyerName: { type: String },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String },
    comment: { type: String, required: true },
    images: [{ type: String }],
    helpful: { type: Number, default: 0 },
    verified: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now }
  }],
  avgRating: { type: Number, default: 0 },
  reviewCount: { type: Number, default: 0 },
  createdAt:         { type: Date, default: Date.now },
});

module.exports = mongoose.model('FactoryProduct', factoryProductSchema);