const mongoose = require('mongoose');

const deliveryProfileSchema = new mongoose.Schema({
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true }, // e.g. "Nationwide + Lagos Pickup"
  deliveryTypes: [{ type: String, enum: ['standard', 'waybill', 'pickup'] }],
  pickupDetails: {
    type: Map,
    of: {
      address: { type: String }
    }
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date }
});

module.exports = mongoose.model('DeliveryProfile', deliveryProfileSchema);