const mongoose = require("mongoose");

const transactionSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: [
      "payment",
      "escrow",
      "escrow_fee",
      "withdrawal",
      "withdrawal_request",
      "topup",
      "platform_fee",
      "completed",
      "refund",
      "escrow_debit",
      "service_payment",
      "service_completed",
      "subscription",
      "bonus",       
      "bonus_used",
    ],
    required: true,
  },
  amount: { type: Number, required: true },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
  ticketId: { type: String },
  storeName: { type: String },
  orderIds: [{ type: String }],
  status: {
    type: String,
    enum: ["pending", "completed", "failed"],
    default: "pending",
  },
  description: { type: String },
  createdAt: { type: Date, default: Date.now },
});

const walletSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    unique: true,
  },
  balance: { type: Number, default: 0, min: 0 },
  buyerEscrowBalance: { type: Number, default: 0, min: 0 },
  escrowBalance: { type: Number, default: 0, min: 0 },
  payoutBalance: { type: Number, default: 0, min: 0 },
  transactions: [transactionSchema],
  bonusBalance: { type: Number, default: 0, min: 0 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// Virtual: withdrawable = balance + payoutBalance
walletSchema.virtual("withdrawableBalance").get(function () {
  return this.balance + this.payoutBalance;
});

// Sync updatedAt
walletSchema.pre("save", function (next) {
  this.updatedAt = Date.now();
  next();
});

module.exports = mongoose.model("Wallet", walletSchema);
