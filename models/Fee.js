// models/Fee.js
const mongoose = require('mongoose');

const feeSchema = new mongoose.Schema({
  type: {
    type: String,
    required: true,
    enum: ['general', 'food'], 
  },
  min: { type: Number, required: true, min: 0 },
  max: { type: Number, default: Infinity },
  fee: { type: Number, required: true, min: 0 },
});

module.exports = mongoose.model('Fee', feeSchema);