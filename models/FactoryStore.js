const mongoose = require('mongoose');

const factoryStoreSchema = new mongoose.Schema({
  name:          { type: String, required: true, trim: true },
  slug:          { type: String, required: true, unique: true, lowercase: true, trim: true },
  description:   { type: String, trim: true },
  images:        [{ type: String }], // slideshow
  address:       { type: String, trim: true },
  location: {
    state:       { type: String },
    lgas:        [{ type: String }],
    fullAddress: { type: String },
  },
  deliveryScope: {
    type: String,
    enum: ['nationwide', 'selected', 'local'],
    default: 'nationwide'
  },
  allowedDeliveryStates: [{ type: String }],
  whatsapp:      { type: String, required: true },
  socialLinks: {
    instagram: String,
    facebook:  String,
    twitter:   String,
    tiktok:    String,
    email:     String,
  },
  owner:         { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
   businessType: {
    type: String,
    enum: ['factory', 'wholesaler'],
    required: true,
    default: 'factory'
  },
  status:        { type: String, enum: ['active', 'inactive'], default: 'active' },
  views:         { type: Number, default: 0 },
  favoritesCount:{ type: Number, default: 0 },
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
  createdAt:     { type: Date, default: Date.now },
});

module.exports = mongoose.model('FactoryStore', factoryStoreSchema);