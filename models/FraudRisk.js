
const mongoose = require("mongoose");

const fraudRiskSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    unique: true,
  },
  riskScore: { type: Number, default: 0, min: 0, max: 100 }, // 0-100
  flags: [String], // e.g., "high_velocity_funding", "shared_device"
  lastFlaggedAt: Date,
  metadata: {
    ipCount: { type: Number, default: 1 },
    deviceCount: { type: Number, default: 1 },
    fundingVelocity: Number,
    signupToFundingMinutes: Number,
    totalFunded: { type: Number, default: 0 },
  },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("FraudRisk", fraudRiskSchema);
