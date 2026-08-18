// controllers/couponController.js
const Coupon = require('../models/Coupon');
const Order = require('../models/Order');
const logger = require('../middlewares/logger');

const createCoupon = async (req, res) => {
  try {
    const {
      code,
      type,
      discount,
      maxUses,
      minOrderAmount,
      expiresAt,
      applicableTo = 'stores',
      storeIds,        // ← Accept array
      orderId,
      oneTimePerOrder,
    } = req.body;

    if (!code || !type || !discount) {
      return res.status(400).json({ message: 'Code, type, and discount are required' });
    }

    const existing = await Coupon.findOne({ code: code.toUpperCase() });
    if (existing) return res.status(400).json({ message: 'Coupon code already exists' });

    // Resolve "all my stores" automatically
    let finalStoreIds = [];
    if (applicableTo === 'stores' && (!storeIds || storeIds.length === 0)) {
      const vendorStores = await Store.find({ vendor: req.user._id }).select('_id');
      finalStoreIds = vendorStores.map(s => s._id);
    } else if (storeIds) {
      finalStoreIds = storeIds;
    }

    const coupon = await Coupon.create({
      code: code.toUpperCase().trim(),
      type,
      discount: parseFloat(discount),
      maxUses: maxUses || 0,
      usedCount: 0,
      minOrderAmount: minOrderAmount || 0,
      expiresAt: expiresAt || null,
      applicableTo,
      storeIds: finalStoreIds,
      orderId: applicableTo === 'order' ? orderId : null,
      oneTimePerOrder: !!oneTimePerOrder,
      createdBy: req.user._id,
    });

    res.status(201).json({ message: 'Coupon created', coupon });
  } catch (error) {
    logger.error(`Create coupon failed: ${error.message}`);
    res.status(500).json({ message: 'Failed to create coupon' });
  }
};

const validateCoupon = async (req, res) => {
  try {
    const { code, items, total } = req.body;
    if (!code || !items?.length || !total) {
      return res.status(400).json({ message: 'Code, items, and total are required' });
    }

    const coupon = await Coupon.findOne({ code: code.toUpperCase() });
    if (!coupon) return res.status(404).json({ message: 'Invalid coupon code' });

    if (coupon.expiresAt && new Date(coupon.expiresAt) < new Date()) {
      return res.status(410).json({ message: 'Coupon expired' });
    }

    if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
      return res.status(410).json({ message: 'Coupon usage limit reached' });
    }

    if (total < coupon.minOrderAmount) {
      return res.status(400).json({ message: `Minimum order: ₦${coupon.minOrderAmount}` });
    }

    // NEW: Store-specific validation using storeIds array
if (coupon.applicableTo === 'stores' && coupon.storeIds?.length > 0) {
    const validStoreIds = coupon.storeIds.map(id => id.toString());
    const matchingItems = items.filter(item => {
        const id = typeof item.storeId === 'object' ? item.storeId._id : item.storeId;
        return validStoreIds.includes(id.toString());
    });

    if (matchingItems.length === 0) {
        return res.status(400).json({ message: 'Coupon not valid for any items in your cart' });
    }

    // Build accurate store name map (handles both string ID and full object)
    const storeIdToName = {};
    items.forEach(cartItem => {
        const storeId = typeof cartItem.storeId === 'object' 
            ? cartItem.storeId._id 
            : cartItem.storeId;

        const storeName = typeof cartItem.storeId === 'object'
            ? (cartItem.storeId.name || 'Unnamed Store')
            : (cartItem.storeName || 'Unknown Store');

        if (storeId) storeIdToName[storeId.toString()] = storeName;
    });

    const applicableSubtotal = matchingItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const discountAmount = coupon.type === 'percent'
        ? (applicableSubtotal * coupon.discount) / 100
        : coupon.discount;

    const finalDiscount = Math.min(discountAmount, applicableSubtotal);

    const storeNames = [...new Set(
        matchingItems.map(item => {
            const id = typeof item.storeId === 'object' ? item.storeId._id : item.storeId;
            return storeIdToName[id?.toString()] || 'Unknown Store';
        })
    )];

    return res.json({
        valid: true,
        discount: finalDiscount,
        type: coupon.type,
        storeNames,
        appliedToStores: matchingItems.map(i => 
            typeof i.storeId === 'object' ? i.storeId._id : i.storeId
        ),
        message: `Applied to ${storeNames.join(', ')}`,
    });
}


    // For 'all' or old coupons
    const discountAmount = coupon.type === 'percent'
      ? (total * coupon.discount) / 100
      : coupon.discount;

    res.json({
      valid: true,
      discount: discountAmount,
      type: coupon.type,
      message: 'Coupon applied!',
    });
  } catch (error) {
    logger.error(`Validate coupon failed: ${error.message}`);
    res.status(500).json({ message: 'Validation failed' });
  }
};

const useCoupon = async (req, res) => {
  try {
    const { code, orderId } = req.body;
    const coupon = await Coupon.findOne({ code: code.toUpperCase() });
    if (!coupon) return res.status(404).json({ message: 'Coupon not found' });

    coupon.usedCount += 1;
    coupon.usedBy.push(req.user._id);

    if (coupon.oneTimePerOrder || coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) {
      coupon.expiresAt = new Date(); // Mark as expired
    }

    await coupon.save();
    res.json({ message: 'Coupon applied successfully' });
  } catch (error) {
    logger.error(`Use coupon failed: ${error.message}`);
    res.status(500).json({ message: 'Failed to apply coupon' });
  }
};

const getMyCoupons = async (req, res) => {
  try {
    const coupons = await Coupon.find({ createdBy: req.user._id })
      .select('code type discount maxUses usedCount expiresAt createdAt applicableTo orderId')
      .sort({ createdAt: -1 });
    res.json({ coupons });
  } catch (error) {
    res.status(500).json({ message: 'Failed to fetch coupons' });
  }
};

const deleteCoupon = async (req, res) => {
  try {
    const coupon = await Coupon.findOne({ _id: req.params.id, createdBy: req.user._id });
    if (!coupon) return res.status(404).json({ message: 'Coupon not found' });
    await coupon.deleteOne();
    res.json({ message: 'Coupon deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Failed to delete' });
  }
};

module.exports = { createCoupon, validateCoupon, useCoupon, getMyCoupons, deleteCoupon };


