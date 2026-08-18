// models/PlatformSettings.js
// A single-document collection that stores global platform toggles.

const mongoose = require('mongoose');

const platformSettingsSchema = new mongoose.Schema({
  // Only ever one doc — use singleton pattern
  singleton: { type: String, default: 'global', unique: true },

  // When true: user posts are auto-approved without admin review
  urgentRequestAutoApprove: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.model('PlatformSettings', platformSettingsSchema);