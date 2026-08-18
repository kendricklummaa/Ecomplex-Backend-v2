// controllers/urgentRequestsController.js
const { uploadMedia } = require('../config/aws');
const Urgentrequest = require('../models/Urgentrequest');
const Platformsettings = require('../models/Platformsettings');
const User = require('../models/User');

// ── Helper: get or create platform settings ───────────────────────
async function getSettings() {
  let s = await Platformsettings.findOne({ singleton: 'global' });
  if (!s) s = await Platformsettings.create({ singleton: 'global' });
  return s;
}

// ── GET ALL  (public — only approved posts) ───────────────────────
const getAll = async (req, res) => {
  try {
    const requests = await Urgentrequest.find({ approvalStatus: 'approved' })
      .sort({ createdAt: -1 })
      .populate('postedBy', 'firstName lastName')
      .lean();
    res.json(requests);
  } catch (err) {
    console.error('URGENT REQUEST ERROR:', err);
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── GET ALL FOR ADMIN  (all statuses + pending queue) ─────────────
const getAllAdmin = async (req, res) => {
  try {
    if (req.user.role !== 'super-admin') {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    const requests = await Urgentrequest.find()
      .sort({ createdAt: -1 })
      .populate('postedBy', 'firstName lastName')
      .lean();

    const settings = await getSettings();

    res.json({ requests, autoApprove: settings.urgentRequestAutoApprove });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── CREATE  (any logged-in user) ──────────────────────────────────
const create = async (req, res) => {
  try {
    const { text, status } = req.body;
    if (!text) return res.status(400).json({ msg: 'Text is required' });

    const isAdmin = req.user.role === 'super-admin';
    const settings = await getSettings();

    // Determine approval: admins always approved; users depend on toggle
    const approvalStatus =
      isAdmin || settings.urgentRequestAutoApprove ? 'approved' : 'pending';

    let media = [];
    const files = req.files?.media || [];
    if (files.length > 0) {
      const uploads = await Promise.all(
        files.map((file) =>
          uploadMedia(file.path, 'guuzell/urgent-requests', file.mimetype)
        )
      );
      media = uploads;
    }

    const request = await Urgentrequest.create({
      text,
      media,
      status: status || 'active',
      approvalStatus,
      postedBy: req.user._id,
      posterName: `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim(),
      isAdminPost: isAdmin,
    });

    // ── Notify admin if pending ──────────────────────────────
if (approvalStatus === 'pending') {
  try {
    const admin = await User.findOne({ role: 'super-admin', status: 'active' }).select('email').lean();
    if (admin?.email) {
      const { sendEmail } = require('../services/emailService');
      await sendEmail({
        to: admin.email,
        type: 'urgent_request_pending',
        data: {
          posterName: `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || 'A user',
          text: text.slice(0, 300) + (text.length > 300 ? '…' : ''),
          hasMedia: media.length > 0,
          adminUrl: `${process.env.FRONTEND_URL}/admin/urgent-requests`,
        },
      });
    }
  } catch (emailErr) {
    console.error('[Email] urgent_request_pending failed:', emailErr.message);
  }
}

    const message =
      approvalStatus === 'approved'
        ? 'Request posted!'
        : 'Request submitted — pending admin approval.';

    res.status(201).json({ request, message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── APPROVE  (super admin only) ───────────────────────────────────
const approve = async (req, res) => {
  try {
    if (req.user.role !== 'super-admin') {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    const request = await Urgentrequest.findByIdAndUpdate(
      req.params.id,
      { approvalStatus: 'approved', rejectionReason: '' },
      { new: true }
    );
    if (!request) return res.status(404).json({ msg: 'Not found' });
    res.json(request);
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── REJECT  (super admin only) ────────────────────────────────────
const reject = async (req, res) => {
  try {
    if (req.user.role !== 'super-admin') {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    const { reason } = req.body;
    const request = await Urgentrequest.findByIdAndUpdate(
      req.params.id,
      { approvalStatus: 'rejected', rejectionReason: reason || '' },
      { new: true }
    );
    if (!request) return res.status(404).json({ msg: 'Not found' });
    res.json(request);
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── UPDATE STATUS  (super admin only) ─────────────────────────────
const updateStatus = async (req, res) => {
  try {
    if (req.user.role !== 'super-admin') {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    const { status } = req.body;
    const request = await Urgentrequest.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!request) return res.status(404).json({ msg: 'Not found' });
    res.json(request);
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── UPDATE TEXT + MEDIA  (super admin only) ────────────────────────
const update = async (req, res) => {
  try {
    if (req.user.role !== 'super-admin') {
      return res.status(403).json({ msg: 'Not authorized' });
    }

    const request = await Urgentrequest.findById(req.params.id);
    if (!request) return res.status(404).json({ msg: 'Not found' });

    const { text, status, keepMedia } = req.body;

    const allowedStatuses = ['active', 'sold', 'completed'];
    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({ msg: 'Invalid status value' });
    }

    if (text !== undefined) {
      if (!text.trim()) return res.status(400).json({ msg: 'Text cannot be empty' });
      request.text = text.trim();
    }
    if (status !== undefined) request.status = status;

    const kept = keepMedia ? JSON.parse(keepMedia) : request.media;

    const files = req.files?.media || [];
    const newUploads = await Promise.all(
      files.map((file) =>
        uploadMedia(file.path, 'guuzell/urgent-requests', file.mimetype)
      )
    );

    request.media = [...kept, ...newUploads];
    await request.save();
    res.json(request);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── DELETE  (super admin only) ─────────────────────────────────────
const remove = async (req, res) => {
  try {
    if (req.user.role !== 'super-admin') {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    await Urgentrequest.findByIdAndDelete(req.params.id);
    res.json({ msg: 'Deleted' });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── LIKE  (public) ─────────────────────────────────────────────────
const like = async (req, res) => {
  try {
    const fingerprint =
      (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '') +
      '_' +
      (req.headers['user-agent'] || '').slice(0, 40);

    const request = await Urgentrequest.findById(req.params.id);
    if (!request) return res.status(404).json({ msg: 'Not found' });

    if (request.likedBy.includes(fingerprint)) {
      request.likedBy = request.likedBy.filter((f) => f !== fingerprint);
      request.likes = Math.max(0, request.likes - 1);
      await request.save();
      return res.json({ likes: request.likes, liked: false });
    }

    request.likedBy.push(fingerprint);
    request.likes += 1;
    await request.save();
    res.json({ likes: request.likes, liked: true });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── TOGGLE AUTO-APPROVE  (super admin only) ────────────────────────
const toggleAutoApprove = async (req, res) => {
  try {
    if (req.user.role !== 'super-admin') {
      return res.status(403).json({ msg: 'Not authorized' });
    }
    const settings = await getSettings();
    settings.urgentRequestAutoApprove = !settings.urgentRequestAutoApprove;
    await settings.save();
    res.json({ autoApprove: settings.urgentRequestAutoApprove });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── GET MY REQUESTS (logged-in user only) ─────────────────────────
const getMyRequests = async (req, res) => {
  try {
    const requests = await Urgentrequest.find({ postedBy: req.user._id })
      .sort({ createdAt: -1 })
      .lean();
    res.json(requests);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── UPDATE MY REQUEST (owner only) ────────────────────────────────
const updateMyRequest = async (req, res) => {
  try {
    const request = await Urgentrequest.findOne({
      _id: req.params.id,
      postedBy: req.user._id,
    });
    if (!request) return res.status(404).json({ msg: 'Not found or not yours' });

    const { text, status } = req.body;
    if (text !== undefined) {
      if (!text.trim()) return res.status(400).json({ msg: 'Text cannot be empty' });
      request.text = text.trim();
      // Re-queue for approval if edited
      if (req.user.role !== 'super-admin') request.approvalStatus = 'pending';
    }
    if (status && ['active', 'sold', 'completed'].includes(status)) {
      request.status = status;
    }

    const files = req.files?.media || [];
    if (files.length > 0) {
      const newUploads = await Promise.all(
        files.map(f => uploadMedia(f.path, 'guuzell/urgent-requests', f.mimetype))
      );
      request.media = [...request.media, ...newUploads];
    }

    await request.save();
    res.json(request);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error' });
  }
};

// ── DELETE MY REQUEST (owner only) ────────────────────────────────
const deleteMyRequest = async (req, res) => {
  try {
    const request = await Urgentrequest.findOneAndDelete({
      _id: req.params.id,
      postedBy: req.user._id,
    });
    if (!request) return res.status(404).json({ msg: 'Not found or not yours' });
    res.json({ msg: 'Deleted' });
  } catch (err) {
    res.status(500).json({ msg: 'Server error' });
  }
};

module.exports = {
  getAll,
  getAllAdmin,
  create,
  approve,
  reject,
  updateStatus,
  update,
  remove,
  like,
  toggleAutoApprove,
  getMyRequests, 
  updateMyRequest, 
  deleteMyRequest, 
};






// // controllers/urgentRequestController.js
// const { uploadMedia } = require('../config/aws'); 
// const Urgentrequest = require('../models/Urgentrequest');


// // ── GET ALL ─────────────────────────────────────────────
// const getAll = async (req, res) => {
//   try {
//     const requests = await Urgentrequest.find()
//       .sort({ createdAt: -1 })
//       .populate('postedBy', 'firstName lastName')
//       .lean();
//     res.json(requests);
//   } catch (err) {
//     console.error("URGENT REQUEST ERROR:", err);
//     res.status(500).json({ msg: 'Server error' });
//   }
// };

// // ── CREATE (super admin only) ─────────────────────────────────────
// const create = async (req, res) => {
//   try {
//     if (req.user.role !== 'super-admin') {
//       return res.status(403).json({ msg: 'Not authorized' });
//     }
//     const { text, status } = req.body;
//     if (!text) return res.status(400).json({ msg: 'Text is required' });

//     let media = [];
//     const files = req.files?.media || []; // matches the field name from frontend FormData
//     if (files.length > 0) {
//       const uploads = await Promise.all(
//         files.map((file) =>
//           uploadMedia(file.path, 'guuzell/urgent-requests', file.mimetype)
//         )
//       );
//       media = uploads;
//     }

//     const request = await Urgentrequest.create({
//       text,
//       media,
//       status: status || 'active',
//       postedBy: req.user._id,
//     });

//     res.status(201).json(request);
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ msg: 'Server error' });
//   }
// };

// // ── UPDATE STATUS (super admin only) ─────────────────────────────
// const updateStatus = async (req, res) => {
//   try {
//     if (req.user.role !== 'super-admin') {
//       return res.status(403).json({ msg: 'Not authorized' });
//     }
//     const { status } = req.body;
//     const request = await Urgentrequest.findByIdAndUpdate(
//       req.params.id,
//       { status },
//       { new: true }
//     );
//     if (!request) return res.status(404).json({ msg: 'Not found' });
//     res.json(request);
//   } catch (err) {
//     res.status(500).json({ msg: 'Server error' });
//   }
// };

// // ── UPDATE TEXT + STATUS (super admin only) ───────────────────────
// // const update = async (req, res) => {
// //   try {
// //     if (req.user.role !== 'super-admin') {
// //       return res.status(403).json({ msg: 'Not authorized' });
// //     }

// //     const { text, status } = req.body;

// //     const allowedStatuses = ['active', 'sold', 'completed'];
// //     if (status && !allowedStatuses.includes(status)) {
// //       return res.status(400).json({ msg: 'Invalid status value' });
// //     }

// //     const update = {};
// //     if (text !== undefined) {
// //       if (!text.trim()) return res.status(400).json({ msg: 'Text cannot be empty' });
// //       update.text = text.trim();
// //     }
// //     if (status !== undefined) update.status = status;

// //     const request = await Urgentrequest.findByIdAndUpdate(
// //       req.params.id,
// //       update,
// //       { new: true, runValidators: true }
// //     );

// //     if (!request) return res.status(404).json({ msg: 'Not found' });

// //     res.json(request);
// //   } catch (err) {
// //     console.error(err);
// //     res.status(500).json({ msg: 'Server error' });
// //   }
// // };

// const update = async (req, res) => {
//   try {
//     if (req.user.role !== 'super-admin') {
//       return res.status(403).json({ msg: 'Not authorized' });
//     }

//     const request = await Urgentrequest.findById(req.params.id);
//     if (!request) return res.status(404).json({ msg: 'Not found' });

//     const { text, status, keepMedia } = req.body;

//     const allowedStatuses = ['active', 'sold', 'completed'];
//     if (status && !allowedStatuses.includes(status)) {
//       return res.status(400).json({ msg: 'Invalid status value' });
//     }

//     if (text !== undefined) {
//       if (!text.trim()) return res.status(400).json({ msg: 'Text cannot be empty' });
//       request.text = text.trim();
//     }
//     if (status !== undefined) request.status = status;

//     // keepMedia is a JSON array of existing URLs to keep
//     const kept = keepMedia ? JSON.parse(keepMedia) : request.media;

//     // Upload new files if any
//     const files = req.files?.media || [];
//     const newUploads = await Promise.all(
//       files.map((file) => uploadMedia(file.path, 'guuzell/urgent-requests', file.mimetype))
//     );

//     request.media = [...kept, ...newUploads];

//     await request.save();
//     res.json(request);
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ msg: 'Server error' });
//   }
// };

// // ── DELETE (super admin only) ─────────────────────────────────────
// const remove = async (req, res) => {
//   try {
//     if (req.user.role !== 'super-admin') {
//       return res.status(403).json({ msg: 'Not authorized' });
//     }
//     await Urgentrequest.findByIdAndDelete(req.params.id);
//     res.json({ msg: 'Deleted' });
//   } catch (err) {
//     res.status(500).json({ msg: 'Server error' });
//   }
// };

// // ── LIKE (public — rate-limited by IP) ───────────────────────────
// const like = async (req, res) => {
//   try {
//     // Use IP + user-agent as a simple fingerprint
//     const fingerprint =
//       (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '') +
//       '_' +
//       (req.headers['user-agent'] || '').slice(0, 40);

//     const request = await Urgentrequest.findById(req.params.id);
//     if (!request) return res.status(404).json({ msg: 'Not found' });

//     if (request.likedBy.includes(fingerprint)) {
//       // Unlike
//       request.likedBy = request.likedBy.filter((f) => f !== fingerprint);
//       request.likes = Math.max(0, request.likes - 1);
//       await request.save();
//       return res.json({ likes: request.likes, liked: false });
//     }

//     request.likedBy.push(fingerprint);
//     request.likes += 1;
//     await request.save();
//     res.json({ likes: request.likes, liked: true });
//   } catch (err) {
//     res.status(500).json({ msg: 'Server error' });
//   }
// };

// module.exports = { getAll, create, updateStatus, update, remove, like };