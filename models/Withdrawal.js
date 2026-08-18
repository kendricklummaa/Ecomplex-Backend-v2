
const mongoose = require("mongoose");

const withdrawalSchema = new mongoose.Schema({
  requestId: { type: String, required: true, unique: true },
  clientRequestId: { type: String, default: null },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  storeId: { type: mongoose.Schema.Types.ObjectId, ref: "Store" },
  amount: { type: Number, required: true, min: 500 },
  bankName: { type: String, required: true },
  bankAccount: { type: String, required: true },
  bankAccountName: { type: String, required: true },
  status: {
    type: String,
    enum: ["pending", "paid", "rejected"],
    default: "pending",
  },
  adminNote: { type: String },
  source: { type: String, enum: ["topup", "payout"], default: "payout" },
  createdAt: { type: Date, default: Date.now },
});

withdrawalSchema.index({ clientRequestId: 1 }, { unique: true, sparse: true });
withdrawalSchema.index({ status: 1, createdAt: -1 });
withdrawalSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model("Withdrawal", withdrawalSchema);
