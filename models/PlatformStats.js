const mongoose = require('mongoose');

const platformStatsSchema = new mongoose.Schema({
  totalTransactions: { type: Number, default: 168 },
  totalAmountProcessed: { type: Number, default: 2650000 },
  lastUpdated: { type: Date, default: Date.now },
}, { timestamps: true });

module.exports = mongoose.model('PlatformStats', platformStatsSchema);