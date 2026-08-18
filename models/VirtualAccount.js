const mongoose = require("mongoose");

const virtualAccountSchema = new mongoose.Schema({
  userId: { 
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    unique: true,
  },
  accountNumber: { type: String },
  accountName: { type: String },
  bankName: {
    type: String,
    enum: ["PalmPay", "SafeHaven Bank"],
    required: true,
  },
  accountReference: { type: String },
  status: { type: String, enum: ["active", "failed"], default: "active" },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("VirtualAccount", virtualAccountSchema);
