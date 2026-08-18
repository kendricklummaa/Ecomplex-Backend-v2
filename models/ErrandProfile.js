const mongoose = require('mongoose');

const errandProfileSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  profilePic: { type: String }, // Cloudinary URL
  state: { type: String, required: true },
  baseFee: { type: Number, min: 0 }, // optional
  services: [{ type: String }], // e.g. ["Grocery", "Pharmacy", "Document delivery"]
  description: { type: String, maxlength: 500 },
  whatsapp: {
    type: String,
    required: true,
    match: /^\+?\d{10,15}$/,
  },
  completedOrders: { type: Number, default: 0 },
   isOnline: {
    type: Boolean,
    default: true,          
  },
avgRating: { type: Number, default: 0 },
reviewCount: { type: Number, default: 0 },
reviews: [{
  reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewerName: String,
  rating: { type: Number, min: 1, max: 5 },
  comment: String,
  createdAt: { type: Date, default: Date.now }
}],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('ErrandProfile', errandProfileSchema);