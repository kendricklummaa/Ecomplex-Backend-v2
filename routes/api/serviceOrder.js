// routes/api/serviceOrder.js
const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const { restrictToRole } = require('../../middlewares/roleMiddleware');
const upload = require('../../middlewares/multer'); 

const {
  createServiceOrder,
  updateServiceStatus,
  confirmService,
  createOrUpdateErrandProfile,
  getMyErrandProfile,
  getErrandRunners,
  submitServiceReview,
  addFakeReview,
  deleteReview,
  addFakeCompleted,
  reduceFakeCompleted,
  getAllRunnersAdmin,
  deleteErrandProfile,
  toggleRunnerStatus,
} = require('../../controllers/serviceController');
const logger = require('../../middlewares/logger');
const ServiceOrder = require('../../models/ServiceOrder');
const User = require('../../models/User');
const crypto = require('crypto');
const { sendEmail } = require('../../services/emailService');

// Service Orders
router.post('/service/create', verifyToken, createServiceOrder);
router.put('/service/:orderId/status', verifyToken, updateServiceStatus);
router.post('/service/:orderId/confirm', verifyToken, confirmService);

// Errand Profile – use same upload (expects field name 'images')
router.post(
  '/profile',
  verifyToken,
  upload, // ← your existing multer.fields([...])
  createOrUpdateErrandProfile
);

router.get('/my-profile', verifyToken, getMyErrandProfile);
router.get('/runners', getErrandRunners);

// Requested services
router.get('/requested', verifyToken, async (req, res) => {
  try {
    const orders = await ServiceOrder.find({ requesterId: req.user._id })
      .populate('runnerId', 'firstName lastName profilePic whatsapp state')
      .sort({ createdAt: -1 })
      .lean();

    res.json(orders);
  } catch (err) {
    logger.error('Error fetching requested services:', {
      userId: req.user?._id,
      error: err.message,
      stack: err.stack,
    });
    res.status(500).json({ message: 'Server error fetching requested services' });
  }
});

// Received services
router.get('/received', verifyToken, async (req, res) => {
  try {
    const orders = await ServiceOrder.find({ runnerId: req.user._id })
      .populate('requesterId', 'firstName lastName')
      .sort({ createdAt: -1 })
      .lean();

    res.json(orders);
  } catch (err) {
    logger.error('Error fetching received services:', {
      userId: req.user?._id,
      error: err.message,
      stack: err.stack,
    });
    res.status(500).json({ message: 'Server error fetching received services' });
  }
});

// Toggle online/offline
router.put('/profile/toggle-status', verifyToken, toggleRunnerStatus);

// Add to serviceOrder.js routes
router.post('/service/:orderId/resend-code', verifyToken, async (req, res) => {
  try {
    const { orderId } = req.params;
    const order = await ServiceOrder.findOne({ orderId });
    if (!order || order.runnerId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "Unauthorized" });
    }
    if (order.status !== 'delivered') {
      return res.status(400).json({ message: "Not in delivered status" });
    }

    const code = crypto.randomBytes(3).toString("hex").toUpperCase();
    order.verificationCode = code;
    await order.save();

    const requester = await User.findById(order.requesterId);
    await sendEmail({
      to: requester.email,
      type: "service_verification",
      data: { orderId, code },
    });

    res.json({ message: "Verification code resent" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});
// submit real review
router.post('/service/:orderId/review', verifyToken, submitServiceReview);

// Delete profile
router.delete('/profile', verifyToken, deleteErrandProfile);





// Admin Fake review

// List all runners with real stats
router.get('/runners', getAllRunnersAdmin);

router.post('/runners/:runnerId/fake-review', verifyToken, restrictToRole("super-admin"), addFakeReview);
router.delete('/runners/:runnerId/reviews/:reviewIndex', verifyToken, restrictToRole("super-admin"), deleteReview);

// Fake completed counts
router.post('/runners/:runnerId/fake-completed', verifyToken, restrictToRole("super-admin"), addFakeCompleted);
router.post('/runners/:runnerId/reduce-fake-completed', verifyToken, restrictToRole("super-admin"), reduceFakeCompleted);

module.exports = router;
