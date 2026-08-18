// backend/models/Support.js
const mongoose = require("mongoose");

const supportSchema = new mongoose.Schema(
  {
    ticketId: { type: String, unique: true },

    // UPDATED: added "invoice_dispute"
    type: {
      type: String,
      enum: ["support", "dispute", "invoice_dispute"],
      required: true,
    },

    orderId: { type: String },

    // NEW: invoice reference
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Invoice",
      default: null,
    },

    // USE MONGODB _id (ObjectId)
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    guestName: String,
    guestEmail: String,

    subject: {
      type: String,
      required: true,
    },

    issue: {
      type: String,
      required: true,
    },

    // NEW: structured dispute reason
    reason: {
      type: String,
      enum: [
        "not_delivered",
        "not_as_described",
        "unresponsive",
        "partial_delivery",
        "other",
      ],
      default: null,
    },

    // EXISTING
    files: [String],

    // NEW: base64 attachments for mini app uploads
    attachments: {
      type: [
        {
          name: {
            type: String,
            required: true,
          },

          mimeType: {
            type: String,
            required: true,
          },

          size: {
            type: Number,
            required: true,
          },

          // base64 data
          data: {
            type: String,
            select: false,
          },

          uploadedAt: {
            type: Date,
            default: Date.now,
          },
        },
      ],
      default: [],
    },

    messages: [
      {
        sender: {
          type: String,
          enum: ["buyer", "vendor", "super-admin", "guest"],
          required: true,
        },

        text: String,

        files: [String],

        sentAt: {
          type: Date,
          default: Date.now,
        },

        status: {
          type: String,
          enum: ["pending", "sent", "seen"],
          default: "sent",
        },

        seenBy: [
          {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
          },
        ],
      },
    ],

    status: {
      type: String,
      enum: ["Open", "In Progress", "Resolved"],
      default: "Open",
    },

    resolution: String,

    refundAmount: Number,

    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    resolvedAt: Date,
  },
  { timestamps: true },
);

// Auto-generate ticketId
supportSchema.pre("save", function (next) {
  if (!this.ticketId) {
    this.ticketId = `TKT-${Date.now()}-${Math.floor(
      Math.random() * 10000,
    )}`.toUpperCase();
  }

  next();
});

// NEW: index for invoice lookups
supportSchema.index({ invoiceId: 1 });

module.exports = mongoose.model("Support", supportSchema);
