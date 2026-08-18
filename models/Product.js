const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  shortDescription: { type: String, trim: true, maxlength: 100 },
  description: { type: String, trim: true },
  category: { type: String, required: true },
  tags: [{ type: String, trim: true }],
  price: { type: Number, required: true, min: 0 },
  stock: { type: Number, required: true, min: 0 },
  galleryImages: [{ type: String, required: true }],
  variations: [{
    id: { type: Number, required: true },
    options: [{ type: String }],
    price: { type: Number, min: 0 },
    stock: { type: Number, min: 0 },
    image: { type: String },
  }],
  deliveryTypes: [{ type: String, enum: ['standard', 'pickup', 'waybill'] }],
  pickupDetails: {
    type: Map,
    of: {
      address: { type: String },
    },
  },
  minimumBuy: { type: Number, min: 1 },
  condition: { type: String, enum: ['new', 'refurbished', 'used', 'cleaned', 'cracked'] },
  weight: { type: Number, min: 0 },
  dimensions: { type: String },
  material: { type: String },
  brand: { type: String },
  warranty: { type: String },
  origin: { type: String },
  returnPolicy: { type: String },
  attributes: [{
    name: { type: String },
    values: [{ type: String }],
  }],
  store: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true },
  status: { type: String, enum: ['active', 'inactive', 'draft'], default: 'inactive' },

  phoneSpecs: {
    type: Map,
    of: String,  
    default: {},
  },
  
  // REVIEW
  avgRating: { type: Number, default: 0, min: 0, max: 5 },
  reviewCount: { type: Number, default: 0 },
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

  // fake sold
  fakeSold: {
  type: Number,
  default: 0,
  min: 0
},

  // FASHION SEWN
  fashionSewn: {
    requiresMeasurement: { type: Boolean, default: false },
    measurementFields: [{
      type: String,
      enum: [
        'shoulder', 'chest', 'stomach', 'sleeveLength', 'trouserLength',
        'neck', 'wrist', 'height', 'weight', 'capSize', 'ankle', 'thigh'
      ]
    }]
  },

  isHot: {
  type: Boolean,
  default: false
},

  // FOOD
foodSettings: {
  orderType: { type: String, enum: ['instant', 'preOrder'], default: 'instant' },
  prepTime: { type: String },
  cutOffTime: { type: String },
  preOrderFrom: { type: String },
  preOrderTo: { type: String },
  addOns: [{
    name: { type: String, required: true },
    price: { type: Number, required: true, min: 0 }
  }],
  useStoreLgas: { type: Boolean, default: true }
},
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Product', productSchema);

