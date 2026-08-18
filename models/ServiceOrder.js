const mongoose = require("mongoose");

const serviceOrderSchema = new mongoose.Schema({
  orderId: { type: String, unique: true, required: true },
  requesterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  runnerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  description: { type: String, required: true },
  amount: { type: Number, required: true, min: 100 },
  status: {
    type: String,
    enum: ["paid", "in_action", "delivered", "completed"],
    default: "paid",
  },
  verificationCode: { type: String, default: null },
  adminFee: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

serviceOrderSchema.index({ requesterId: 1 });
serviceOrderSchema.index({ runnerId: 1 });

module.exports = mongoose.model("ServiceOrder", serviceOrderSchema);