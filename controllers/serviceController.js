const mongoose = require("mongoose");
const ServiceOrder = require("../models/ServiceOrder");
const User = require("../models/User");
const Wallet = require("../models/Wallet");
const { sendEmail } = require("../services/emailService");
const crypto = require("crypto");
const ErrandProfile = require('../models/ErrandProfile');
const { uploadImage, cloudinary } = require('../config/cloudinary');
const logger = require('../middlewares/logger');
const { getFeeForOrder } = require("./orderController");
const { deleteCloudinaryMedia } = require("../utils/cloudinary");

// FIRST Create service order (tip/request)
const createServiceOrder = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { runnerId, description, amount } = req.body;
    const requesterId = req.user._id;

    if (!runnerId || !description || !amount || amount < 100) {
      throw new Error("Invalid request: missing fields or amount < ₦100");
    }

    // ────────────────────────────────────────────────
    // 1. Fetch all entities
    // ────────────────────────────────────────────────
    const runnerUser = await User.findById(runnerId).session(session);
    if (!runnerUser) throw new Error("Runner not found");

    const requesterWallet = await Wallet.findOne({ userId: requesterId }).session(session);
    if (!requesterWallet) throw new Error("Requester wallet not found");

    const runnerWallet = await Wallet.findOne({ userId: runnerId }).session(session);

    const superAdmin = await User.findOne({ role: "super-admin" }).session(session);
    if (!superAdmin) throw new Error("Super admin not found");

    let adminWallet = await Wallet.findOne({ userId: superAdmin._id }).session(session);
    if (!adminWallet) {
      const [newAdminWallet] = await Wallet.create([{ userId: superAdmin._id }], { session });
      adminWallet = newAdminWallet;
    }

    // ────────────────────────────────────────────────
    // 2. Business logic & validation
    // ────────────────────────────────────────────────
    const adminFee = await getFeeForOrder(amount, false); // false = not food order
    const netAmount = amount - adminFee;

    const availableBalance =
      req.user.role === "vendor"
        ? (requesterWallet.balance || 0) + (requesterWallet.payoutBalance || 0)
        : requesterWallet.balance || 0;

    if (availableBalance < amount) {
      throw new Error(
        `Insufficient funds. Need ₦${amount.toLocaleString()}, available ₦${availableBalance.toLocaleString()}`
      );
    }

    // ────────────────────────────────────────────────
    // 3. Deduct from requester
    // ────────────────────────────────────────────────
    let remaining = amount;

    // Prefer top-up balance first
    if (requesterWallet.balance >= remaining) {
      requesterWallet.balance -= remaining;
      remaining = 0;
    } else {
      remaining -= requesterWallet.balance;
      requesterWallet.balance = 0;
    }

    // Then vendor earnings if needed
    if (remaining > 0 && req.user.role === "vendor") {
      if (requesterWallet.payoutBalance >= remaining) {
        requesterWallet.payoutBalance -= remaining;
        remaining = 0;
      } else {
        throw new Error("Vendor earnings balance insufficient after top-up deduction");
      }
    }

    if (remaining > 0) {
      throw new Error("Deduction logic failed - remaining balance still > 0");
    }

    // Add to escrow
    requesterWallet.buyerEscrowBalance = (requesterWallet.buyerEscrowBalance || 0) + amount;

    // ────────────────────────────────────────────────
    // 4. Create order FIRST (so we have _id)
    // ────────────────────────────────────────────────
    const orderId = `SRV-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const [serviceOrder] = await ServiceOrder.create(
      [
        {
          orderId,
          requesterId,
          runnerId,
          description,
          amount,
          adminFee,
          status: "paid", 
        },
      ],
      { session }
    );

    // ────────────────────────────────────────────────
    // 5. Now record transactions (now that we have order _id)
    // ────────────────────────────────────────────────
    requesterWallet.transactions.push({
      type: "service_payment",
      amount: -amount,
      serviceOrderId: serviceOrder._id,
      status: "pending",
    });

    adminWallet.payoutBalance = (adminWallet.payoutBalance || 0) + adminFee;
    adminWallet.transactions.push({
      type: "platform_fee",
      amount: adminFee,
      serviceOrderId: serviceOrder._id,
      status: "completed",
    });

    runnerWallet.escrowBalance = (runnerWallet.escrowBalance || 0) + netAmount;
    runnerWallet.transactions.push({
      type: "escrow",
      amount: netAmount,
      serviceOrderId: serviceOrder._id,
      status: "pending",
    });

    // ────────────────────────────────────────────────
    // 6. Final save — everything at once
    // ────────────────────────────────────────────────
    await Promise.all([
      requesterWallet.save({ session }),
      runnerWallet.save({ session }),
      adminWallet.save({ session }),
      serviceOrder.save({ session }), // usually not needed after create, but safe
    ]);

    // ────────────────────────────────────────────────
    // 7. Notifications (outside transaction is fine)
    // ────────────────────────────────────────────────
    await sendEmail({
      to: runnerUser.email,
      type: "service_received",
      data: { orderId, amount, requesterName: req.user.firstName },
    });

    await sendEmail({
      to: req.user.email,
      type: "service_created",
      data: { orderId, amount, runnerName: runnerUser.firstName },
    });

    await sendEmail({
      to: superAdmin.email,
      type: "adminNewService",
      data: { orderId, amount, adminFee, requesterName: req.user.firstName, runnerName: runnerUser.firstName },
    });

    await session.commitTransaction();

    return res.status(201).json({
      message: "Service order created and funds held in escrow",
      serviceOrder,
    });
  } catch (err) {
    await session.abortTransaction();
    logger.error("createServiceOrder failed", {
      error: err.message,
      stack: err.stack,
      userId: req.user._id,
      runnerId: req.body.runnerId,
      amount: req.body.amount,
    });
    return res.status(400).json({ message: err.message || "Failed to create service order" });
  } finally {
    session.endSession();
  }
};

const updateServiceStatus = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { orderId } = req.params;
    const { status } = req.body;
    const runnerId = req.user._id;

    const order = await ServiceOrder.findOne({ orderId }).session(session);
    if (!order || order.runnerId.toString() !== runnerId.toString()) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    // Allowed status transitions
    const allowedStatuses = ["in_action", "delivered"];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    // Prevent going backwards or repeating
    if (order.status === "completed") {
      return res.status(400).json({ message: "Already completed" });
    }
    if (status === "in_action" && order.status !== "paid") {
      return res.status(400).json({ message: "Can only start from paid status" });
    }
    if (status === "delivered" && order.status !== "in_action") {
      return res.status(400).json({ message: "Can only mark delivered after in_action" });
    }

    // Generate and send code when moving to delivered
    if (status === "delivered") {
      const code = crypto.randomBytes(3).toString("hex").toUpperCase();
      order.verificationCode = code;

      const requester = await User.findById(order.requesterId).session(session);
      await sendEmail({
        to: requester.email,
        type: "service_verification",
        data: { orderId, code },
      });
    }

    order.status = status;
    await order.save({ session });

    await session.commitTransaction();
    res.json({ message: `Status updated to ${status}`, order });
  } catch (err) {
    await session.abortTransaction();
    logger.error('Status update error:', err);
    res.status(500).json({ message: err.message || 'Server error' });
  } finally {
    session.endSession();
  }
};

// Requester confirms with code
const confirmService = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { orderId } = req.params;
    const { code } = req.body;
    const requesterId = req.user._id;

    const order = await ServiceOrder.findOne({ orderId }).session(session);
    if (!order || order.requesterId.toString() !== requesterId.toString()) {
      return res.status(403).json({ message: "Unauthorized" });
    }

   if (order.status !== "delivered" || !order.verificationCode) {
  return res.status(400).json({ message: "Not ready for confirmation" });
}

    if (order.verificationCode !== code) {
      return res.status(400).json({ message: "Invalid code" });
    }

    order.status = "completed";

    const runnerWallet = await Wallet.findOne({ userId: order.runnerId }).session(session);
    const adminWallet = await Wallet.findOne({ userId: (await User.findOne({ role: "super-admin" }))._id }).session(session);

    // Release to runner
    runnerWallet.escrowBalance -= (order.amount - order.adminFee);
    runnerWallet.payoutBalance += (order.amount - order.adminFee);
    runnerWallet.transactions.push({
      type: "service_completed",
      amount: order.amount - order.adminFee,
      serviceOrderId: order._id,
      status: "completed",
    });

     // Clear buyer escrow 
    const buyerWallet = await Wallet.findOne({ userId: requesterId }).session(session);
    if (!buyerWallet) throw new Error("Buyer wallet not found");

    buyerWallet.buyerEscrowBalance -= order.amount; 

    await ErrandProfile.findOneAndUpdate(
  { user: order.runnerId },
  { 
    $inc: { completedOrders: 1 },
    // Later add review logic here or in separate endpoint
  }
);

    await runnerWallet.save({ session });
    await buyerWallet.save({ session });
    await order.save({ session });

    await sendEmail({
      to: (await User.findById(order.runnerId)).email,
      type: "service_payment_released",
      data: { orderId, amount: order.amount - order.adminFee },
    });

    await session.commitTransaction();
    res.json({ message: "Service confirmed – payment released" });
  } catch (err) {
    await session.abortTransaction();
    res.status(500).json({ message: err.message });
  } finally {
    session.endSession();
  }
};

const createOrUpdateErrandProfile = async (req, res) => {
  try {
    const userId = req.user._id;
    const { state, baseFee, services, description, whatsapp } = req.body;
    const profileImages = req.files?.images || [];

    if (!state || !whatsapp) {
      return res.status(400).json({ message: 'State and WhatsApp are required' });
    }

    let profile = await ErrandProfile.findOne({ user: userId });

    let uploadedPics = profile?.profilePic ? [profile.profilePic] : [];

    if (profileImages.length > 0) {
      const newUploads = await Promise.all(
        profileImages.map(async (file) => {
          if (!file?.path) throw new Error('Invalid file path');
          return await uploadImage(file.path, 'errands/profiles');
        })
      );

      uploadedPics = [...uploadedPics, ...newUploads];
      if (profile?.profilePic) {
        await cloudinary.uploader.destroy(profile.profilePic.split('/').pop().split('.')[0]);
      }
    }

    const data = {
      user: userId,
      state,
      baseFee: baseFee ? Number(baseFee) : undefined,
      services: services ? JSON.parse(services) : [],
      description: description || '',
      whatsapp: whatsapp.replace(/\D/g, ''),
      profilePic: uploadedPics[0] || null,
    };

    let roleUpgraded = false;

    // Always check current role before saving
    const currentUser = await User.findById(userId);

    if (profile) {
      // Update existing profile
      profile = await ErrandProfile.findByIdAndUpdate(profile._id, data, { new: true });
    } else {
      // Create new profile
      profile = await ErrandProfile.create(data);
    }

    // Upgrade role ONLY if still buyer (works for both create & update)
    if (currentUser.role === 'buyer') {
      await User.findByIdAndUpdate(userId, {
        $set: { 
          role: 'vendor',
          isErrandRunner: true,
          errandProfile: profile._id 
        },
      });
      roleUpgraded = true;
    } else if (!profile) {
      // If creating (not updating) and already vendor → just set flags
      await User.findByIdAndUpdate(userId, {
        $set: { 
          isErrandRunner: true,
          errandProfile: profile._id 
        },
      });
    }

    res.status(profile ? 200 : 201).json({
      message: profile ? 'Profile updated' : 'Errand profile created',
      profile,
      roleUpgraded,
      newRole: roleUpgraded ? 'vendor' : currentUser.role
    });
  } catch (err) {
    logger.error('Errand profile error:', err);
   // Clean up any temp files on error
    if (req.files?.images) {
      req.files.images.forEach(file => {
        if (file.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
      });
    }
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// Get own profile (for edit page)
const getMyErrandProfile = async (req, res) => {
  try {
    const profile = await ErrandProfile.findOne({ user: req.user._id });
    if (!profile) return res.status(404).json({ message: 'No errand profile found' });
    res.json({ profile });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Toggle online/offline status
const toggleRunnerStatus = async (req, res) => {
  try {
    const userId = req.user._id;
    const profile = await ErrandProfile.findOne({ user: userId });
    
    if (!profile) {
      return res.status(404).json({ message: 'No errand profile found' });
    }

    profile.isOnline = !profile.isOnline;
    await profile.save();

    res.json({
      message: `You are now ${profile.isOnline ? 'Online' : 'Offline'}`,
      isOnline: profile.isOnline,
    });
  } catch (err) {
    logger.error('Toggle runner status error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get all errand runners (for public /errands page)
const getErrandRunners = async (req, res) => {
  try {
    const runners = await ErrandProfile.find({ isOnline: true }) 
      .populate('user', '_id firstName lastName')
      .lean();
    res.json(runners);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

const deleteErrandProfile = async (req, res) => {
  try {
    const userId = req.user._id;
    const profile = await ErrandProfile.findOne({ user: userId });
    
    if (!profile) {
      return res.status(404).json({ message: 'No errand profile found' });
    }

     // Delete profile
    if (profile.profilePic) {
      await deleteCloudinaryMedia([profile.profilePic]);
    }

    await ErrandProfile.deleteOne({ user: userId });
    
    // Reset user flags
    await User.findByIdAndUpdate(userId, {
      $unset: { errandProfile: 1 },
      $set: { isErrandRunner: false }
    });

    res.json({ message: 'Errand profile deleted successfully' });
  } catch (err) {
    logger.error('Delete errand profile error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Submit review for a completed service (requester only, one-time)
const submitServiceReview = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { rating, comment } = req.body;
    const reviewerId = req.user._id;

    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ message: "Rating must be between 1 and 5" });
    }
    if (!comment?.trim()) {
      return res.status(400).json({ message: "Comment is required" });
    }

    const order = await ServiceOrder.findOne({ orderId });
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.requesterId.toString() !== reviewerId.toString()) {
      return res.status(403).json({ message: "Not authorized" });
    }
    if (order.status !== "completed") {
      return res.status(400).json({ message: "Can only review completed services" });
    }
    if (order.hasReviewed) {
      return res.status(400).json({ message: "You have already reviewed this service" });
    }

    const runnerProfile = await ErrandProfile.findOne({ user: order.runnerId });
    if (!runnerProfile) return res.status(404).json({ message: "Runner profile not found" });

    // Add review
    const newReview = {
      reviewerId,
      reviewerName: req.user.firstName + " " + (req.user.lastName || ""),
      rating,
      comment: comment.trim(),
    };

    runnerProfile.reviews.push(newReview);
    runnerProfile.reviewCount = runnerProfile.reviews.length;

    // Recalculate average rating
    const totalRating = runnerProfile.reviews.reduce((sum, r) => sum + r.rating, 0);
    runnerProfile.avgRating = Number((totalRating / runnerProfile.reviewCount).toFixed(1));

    await runnerProfile.save();

    // Mark order as reviewed (prevent duplicate)
    order.hasReviewed = true;
    await order.save();

    res.status(201).json({ message: "Review submitted successfully", review: newReview });
  } catch (err) {
    logger.error('Service review error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};


// admin fake review and completed counts

// Get all runners with populated real data (for admin)
const getAllRunnersAdmin = async (req, res) => {
  try {
     const runners = await ErrandProfile.find({ isOnline: true }) 
      .populate('user', 'firstName lastName email')
      .lean();

    res.json(runners);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Add fake review to runner
const addFakeReview = async (req, res) => {
  try {
    const { runnerId } = req.params;
    const { reviewerName, rating, comment, date } = req.body;

    if (!reviewerName || !rating || rating < 1 || rating > 5 || !comment?.trim()) {
      return res.status(400).json({ message: 'Missing or invalid review data' });
    }

    const profile = await ErrandProfile.findById(runnerId);
    if (!profile) return res.status(404).json({ message: 'Runner not found' });

    profile.reviews.push({
      reviewerId: null,           // fake = no real user
      reviewerName: reviewerName.trim(),
      rating: Number(rating),
      comment: comment.trim(),
      createdAt: date ? new Date(date) : new Date(),
    });

    profile.reviewCount = profile.reviews.length;
    const total = profile.reviews.reduce((sum, r) => sum + r.rating, 0);
    profile.avgRating = Number((total / profile.reviewCount).toFixed(1));

    await profile.save();

    res.status(201).json({ message: 'Fake review added' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Delete any review (real or fake) by index
const deleteReview = async (req, res) => {
  try {
    const { runnerId, reviewIndex } = req.params;

    const profile = await ErrandProfile.findById(runnerId);
    if (!profile) return res.status(404).json({ message: 'Runner not found' });

    if (reviewIndex < 0 || reviewIndex >= profile.reviews.length) {
      return res.status(400).json({ message: 'Invalid review index' });
    }

    profile.reviews.splice(reviewIndex, 1);
    profile.reviewCount = profile.reviews.length;

    if (profile.reviewCount > 0) {
      const total = profile.reviews.reduce((sum, r) => sum + r.rating, 0);
      profile.avgRating = Number((total / profile.reviewCount).toFixed(1));
    } else {
      profile.avgRating = 0;
    }

    await profile.save();

    res.json({ message: 'Review deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Add fake completed count (with date)
const addFakeCompleted = async (req, res) => {
  try {
    const { runnerId } = req.params;
    const { count, date } = req.body; // count = how many to add, date = fake completion date

    if (!count || count < 1 || !date) {
      return res.status(400).json({ message: 'Invalid count or date' });
    }

    const profile = await ErrandProfile.findById(runnerId);
    if (!profile) return res.status(404).json({ message: 'Runner not found' });

    profile.completedOrders += Number(count);

    // Optional: could store fake dates in an array, but for simplicity just increment
    await profile.save();

    res.json({ message: `Added ${count} fake completed orders` });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Reduce fake completed count (min 0)
const reduceFakeCompleted = async (req, res) => {
  try {
    const { runnerId } = req.params;
    const { count } = req.body;

    if (!count || count < 1) {
      return res.status(400).json({ message: 'Invalid count' });
    }

    const profile = await ErrandProfile.findById(runnerId);
    if (!profile) return res.status(404).json({ message: 'Runner not found' });

    profile.completedOrders = Math.max(0, profile.completedOrders - Number(count));
    await profile.save();

    res.json({ message: `Reduced ${count} fake completed orders` });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};


module.exports = { createServiceOrder, updateServiceStatus, confirmService, createOrUpdateErrandProfile, getMyErrandProfile, getErrandRunners, submitServiceReview, getAllRunnersAdmin,
  addFakeReview,
  deleteReview,
  addFakeCompleted,
  reduceFakeCompleted,
  toggleRunnerStatus,
  deleteErrandProfile  
};