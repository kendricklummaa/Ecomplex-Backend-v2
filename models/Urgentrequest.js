// models/Urgentrequest.js  ← replace your existing model

const mongoose = require('mongoose');

const urgentRequestSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true },
  media: [{ type: String }],

  // 'active' | 'sold' | 'completed'  — trade status shown publicly
  status: {
    type: String,
    enum: ['active', 'sold', 'completed'],
    default: 'active',
  },

  // 'pending' | 'approved' | 'rejected'  — moderation state
  approvalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
  },

  postedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },

  // Cache the poster's name so public feed doesn't need a join
  posterName: { type: String, default: '' },

  // true = posted by super-admin themselves
  isAdminPost: { type: Boolean, default: false },

  likes: { type: Number, default: 0 },
  likedBy: [{ type: String }],

  rejectionReason: { type: String, default: '' },

  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Urgentrequest', urgentRequestSchema);



// // models/UrgentRequest.js
// const mongoose = require('mongoose');

// const urgentRequestSchema = new mongoose.Schema({
//   text: { type: String, required: true, trim: true },
//   media: [{ type: String }], // cloudinary URLs
//   status: {
//     type: String,
//     enum: ['active', 'sold', 'completed'],
//     default: 'active',
//   },
//   postedBy: {
//     type: mongoose.Schema.Types.ObjectId,
//     ref: 'User',
//     required: true,
//   },
//   likes: { type: Number, default: 0 },
//   // store IP/fingerprints to prevent duplicate likes (no auth required)
//   likedBy: [{ type: String }],
//   createdAt: { type: Date, default: Date.now },
// });

// module.exports = mongoose.model('UrgentRequest', urgentRequestSchema);