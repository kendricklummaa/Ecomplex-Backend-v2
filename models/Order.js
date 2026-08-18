const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema({
  orderId: { type: String, unique: true, required: true },
  buyerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  clientRequestId: {
    type: String,
    default: null,
  },
  storeId: {
    type: mongoose.Schema.Types.ObjectId,
    required: false,
    default: null,
  },
    storeType: {
    type: String,
    enum: ['normal', 'factory'],
    default: null,              
  },
  items: [
    {
      productId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Product",
        required: false,
      },
      variationId: { type: String },
      quantity: { type: Number, required: true, min: 1 },
      price: { type: Number, required: true, min: 0 },
      name: { type: String },
      variationName: { type: String },
      category: {
      type: String,
      required: false, 
    },
      addOns: [
        {
          name: String,
          price: Number,
          quantity: Number,
        },
      ],
      storeType: {
      type: String,
      enum: ['normal', 'factory'],
      default: 'normal'
    },
      factoryProductId: { type: mongoose.Schema.Types.ObjectId, ref: 'FactoryProduct', default: null },
      foodSettings: {
        orderType: String,
        prepTime: String,
        cutOffTime: String,
        preOrderFrom: Date,
        preOrderTo: Date,
      },
      note: { type: String, trim: true },
      deliveryMethod: { type: String, default: 'none' },
      pickupState: { type: String, default: null },

      deliveryFee:      { type: Number, default: 0 },           
      estDelivery:      { type: String, default: "TBD" },       
      selectedDeliveryState: { type: String, default: null },   
      selectedLga:      { type: String, default: null },
    },
  ],
  total: { type: Number, required: true, min: 0 },
  adminFee: { type: Number, required: true, min: 0, default: 0 },
  deliveryFee:      { type: Number, default: 0 },              
  estDelivery:      { type: String, default: "TBD" }, 
  status: {
    type: String,
    enum: ["processing", "shipped", "delivered", "completed"],
    default: "processing",
  },
  dispute: { type: mongoose.Schema.Types.ObjectId, ref: "Support" },
  disputeStatus: {
    type: String,
    enum: ["none", "open", "resolved"],
    default: "none",
  },
  addresses: {
    type: Object,
    default: {},
  },
  tracking: { type: String },
  verificationCode: { type: String },
  estDelivery: { type: String },
  discount: { type: Number, default: 0 },
  couponCode: { type: String, default: null },
  hasReviewed: {
    type: Boolean,
    default: false,
  },
  reviews: [{
  buyerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  buyerName: { type: String },
  rating: { type: Number, min: 1, max: 5 },
  title: { type: String, default: '' },
  comment: { type: String, required: true },
  images: [{ type: String }],
  verified: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
}],

avgRating: { type: Number, default: 0 },
reviewCount: { type: Number, default: 0 },
  invoiceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Invoice',
    default: null,  
  },
  reviewedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

//  INDEXES THE SCHEMA
orderSchema.index({ storeId: 1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ buyerId: 1, createdAt: -1 });
orderSchema.index({ invoiceId: 1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ clientRequestId: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("Order", orderSchema);
