const mongoose = require("mongoose");

const moniepointServiceAccountSchema = new mongoose.Schema(
  {
    bankName: {
      type: String,
      required: true,
      default: "Moniepoint",
      trim: true,
    },
    accountNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    accountName: {
      type: String,
      required: true,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    description: {
      type: String,
      default:
        "Primary Moniepoint account for receiving wallet funding via email alerts",
    },
  },
  { timestamps: true }
);

// Ensure only one active account (optional but recommended)
moniepointServiceAccountSchema.index({ isActive: 1 });

module.exports = mongoose.model(
  "ServiceAccount",
  moniepointServiceAccountSchema
);
