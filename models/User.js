const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  uid: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  emailVerified: { type: Boolean, default: false },
  firstName: { type: String, default: "" },
  lastName: { type: String, default: "" },
  telegram_id: {
    type: String,
    default: null,
  },
  telegram_username: {
    type: String,
    default: null,
  },
  role: {
    type: String,
    enum: ["buyer", "vendor", "super-admin", "partner"],
    default: "buyer",
  },
  isAdmin: { type: Boolean, default: false },
  permissions: { type: [String], default: [] },
  country: { type: String, required: true },
  refreshToken: { type: String },
  status: { type: String, enum: ["active", "suspended"], default: "active" },
  currentFundingCode: {
    type: String,
    default: undefined,
  },
  fundingCodeExpires: { type: Date },
  createdAt: { type: Date, default: Date.now },
  lastActive: { type: Date, default: Date.now },
  stores: [{ type: mongoose.Schema.Types.ObjectId, ref: "Store" }],
  phoneNumber: { type: String },
  walletId: { type: mongoose.Schema.Types.ObjectId, ref: "Wallet" },
  isNewUser: { type: Boolean, default: true },
  signupBonusCredited: { type: Boolean, default: false },
  favorites: {
    products: [{ type: mongoose.Schema.Types.ObjectId, ref: "Product" }],
    stores: [{ type: mongoose.Schema.Types.ObjectId, ref: "Store" }],
  },
  isErrandRunner: {
  type: Boolean,
  default: false,
},
errandProfile: {
  type: mongoose.Schema.Types.ObjectId,
  ref: 'ErrandProfile',
  default: null,
},
lastSeen: { type: Date, default: null },
subscriptionPlan: {
  type: String,
  enum: ['bronze', 'gold', 'diamond', 'elite'],
  default: null
},
subscriptionExpiresAt: { type: Date },
// Add to userSchema:
referralSlug: { type: String, default: null }, // slug of the partner they signed up through
referralPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralPartner', default: null },
});

userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ status: 1, lastActive: -1 });

module.exports = mongoose.model("User", userSchema);
