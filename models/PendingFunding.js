const mongoose = require("mongoose");

const pendingFundingSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true },
    narration: { type: String, required: true },
    senderName: { type: String },
    messageId: { type: String, unique: true, sparse: true },
    transactionDate: { type: Date, default: Date.now },
    claimed: { type: Boolean, default: false },
    claimedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    claimedAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model("PendingFunding", pendingFundingSchema);
