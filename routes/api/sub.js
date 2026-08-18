// routes/api/sub.js
const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const { subscriptionPlans, getUserPlan } = require('../../utils/subscriptionPlans');
const User = require('../../models/User');
const Store = require('../../models/Store');
const Product = require('../../models/Product');
const { subscribeToPlan } = require('../../controllers/orderController');

// ==================== MIDDLEWARE ====================

const checkStoreCreationLimit = async (req, res, next) => {
  try {
    const user = await User.findOne({ uid: req.user.uid });
    if (!user) return res.status(401).json({ message: "User not found" });

    const currentStoreCount = await Store.countDocuments({ vendor: user._id });

    const plan = getUserPlan(user);
    if (currentStoreCount >= plan.storesAllowed) {
      return res.status(403).json({
        message: `You have reached the maximum number of stores (${plan.storesAllowed}) allowed in your ${plan.name} plan.`,
        upgrade: true,
        currentPlan: user.subscriptionPlan,
        limit: plan.storesAllowed
      });
    }

    req.currentUser = user;   // attach for next middleware if needed
    next();
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error checking subscription limit" });
  }
};

const checkProductCreationLimit = async (req, res, next) => {
  try {
    const user = await User.findOne({ uid: req.user.uid });
    if (!user) return res.status(401).json({ message: "User not found" });

    const totalProducts = await Product.countDocuments({
      store: { $in: user.stores || [] }
    });

    const plan = getUserPlan(user);
    if (totalProducts >= plan.maxProducts) {
      return res.status(403).json({
        message: `You have reached the maximum product limit (${plan.maxProducts}) for your ${plan.name} plan.`,
        upgrade: true,
        currentPlan: user.subscriptionPlan
      });
    }
    next();
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error checking product limit" });
  }
};

// ==================== ROUTES ====================

// Get all plans
router.get('/plans', (req, res) => {
  res.json(subscriptionPlans);
});

// Check before creating store (used by frontend)
router.post('/check-store-limit', verifyToken, checkStoreCreationLimit, (req, res) => {
  res.json({ allowed: true, plan: getUserPlan(req.currentUser) });
});

// Check before creating product
router.post('/check-product-limit', verifyToken, checkProductCreationLimit, (req, res) => {
  res.json({ allowed: true });
});




module.exports = router;