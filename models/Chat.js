const mongoose = require("mongoose");

const chatSchema = new mongoose.Schema(
  {
    participants: [
      {
        userId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
        role: {
          type: String,
          enum: ["buyer", "vendor"],
          required: true,
        },
      },
    ],

    participantIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    chatKey: {
      type: String,
      unique: true,
    },

    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    chatKey: {
      type: String,
      unique: true,
    },

    urgentRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Urgentrequest",
      default: null,
    },

     urgentRequestSnippet: {
      type: String,
      default: null,
    },

    chatType: {
  type: String,
  enum: ['store', 'support', 'trade'],
  default: 'store',
},

    lastMessage: {
      text: String,
      senderId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      sentAt: Date,
    },

    isActive: { type: Boolean, default: true },

    relatedOrderId: { type: String },
    relatedInvoiceId: { type: mongoose.Schema.Types.ObjectId, ref: "Invoice" },

    messages: [
      {
        senderId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
        text: { type: String },
        attachments: [
          {
            url: String,
            type: {
              type: String,
              enum: ["image", "video", "file", "audio"],
            },
            name: String,
            size: Number,
            mime: String,
          },
        ],
        isSystem: { type: Boolean, default: false },
        status: { type: String, enum: ["sent", "seen"], default: "sent" },
        systemType: {
          type: String,
          enum: [
            "invoice_created",
            "invoice_paid",
            "payment_confirmed",
            "order_updated",
            "general",
            "dispute_linked",
          ],
        },
        relatedInvoiceId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Invoice",
        },
        relatedOrderId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Order",
          default: null,
        },
        createdAt: { type: Date, default: Date.now },
      },
    ],

    unreadCount: {
      type: Map,
      of: Number,
      default: () => new Map(),
    },
  },
  { timestamps: true },
);

// One chat per buyer-vendor-store combination
chatSchema.index({ chatKey: 1 }, { unique: true });
chatSchema.index({ "participants.userId": 1 });
chatSchema.index({ storeId: 1 });
chatSchema.index({ urgentRequestId: 1 }); 

module.exports = mongoose.model("Chat", chatSchema);
