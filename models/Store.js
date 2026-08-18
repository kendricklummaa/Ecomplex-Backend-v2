//models/Store.js
const mongoose = require("mongoose");

const storeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, required: true, trim: true },
  storeLocation: {
    state: { type: String, required: true },
    lgas: [{ type: String, required: true }],
    address: { type: String, required: true, trim: true },
  },
  logo: { type: String }, // Cloudinary URL for main logo
  images: [{ type: String }], // Up to 3 storefront images
  category: {
    type: String,
    required: true,
    enum: [
      "electronics",
      "phones",
      "food",
      "meals",
      "herbs",
      "hairs",
      "clothes",
      "shoes",
      "accessories",
      "home",
      "beauty",
      "sports",
      "toys",
      "books",
      "fashion-sewn",
    ],
  },
  socialLinks: {
    whatsapp: { type: String, trim: true }, 
    facebook: { type: String, trim: true },
    instagram: { type: String, trim: true },
    twitter: { type: String, trim: true },
    tiktok: { type: String, trim: true },
  },
  subdomain: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  status: {
    type: String,
    enum: ["pending", "active", "inactive", "rejected"],
    default: "pending",
  },
  products: [{ type: mongoose.Schema.Types.ObjectId, ref: "Product" }],
  views: { type: Number, default: 0 },
  ratings: { type: Number, default: 0 }, // Average rating (0-5)
  ratingCount: { type: Number, default: 0 }, // Number of ratings
  favoritesCount: { type: Number, default: 0 },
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

  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("Store", storeSchema);
