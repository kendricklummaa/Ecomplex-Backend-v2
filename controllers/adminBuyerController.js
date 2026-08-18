// controllers/adminBuyerController.js
const User = require('../models/User');
const Order = require('../models/Order');
const logger = require('../middlewares/logger');

const getAllBuyers = async (req, res) => {
  try {
    const buyers = await User.find({ role: 'buyer' })
      .select('firstName lastName email status lastActive')
      .lean();

    const buyersWithStats = buyers.map(b => ({
      _id: b._id,
      firstName: b.firstName,
      lastName: b.lastName,
      email: b.email,
      status: b.status,
      lastActive: b.lastActive,
      orderCount: 0 // we'll leave this as 0 or enhance later if needed
    }));

    res.json(buyersWithStats);
  } catch (error) {
    logger.error('getAllBuyers error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const getBuyerDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const buyer = await User.findById(id).lean();

    if (!buyer || buyer.role !== 'buyer') {
      return res.status(404).json({ message: 'Buyer not found' });
    }

    res.json(buyer);
  } catch (error) {
    logger.error('getBuyerDetails error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const getBuyerOrders = async (req, res) => {
  try {
    const { id } = req.params;

    const buyer = await User.findOne({ _id: id, role: 'buyer' });
    if (!buyer) {
      return res.status(404).json({ message: 'Buyer not found' });
    }

    const orders = await Order.find({ buyerId: id })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('orderId total status createdAt items')
      .populate('items.productId', 'name images')  
      .lean();

    res.json(orders);
  } catch (error) {
    logger.error('getBuyerOrders error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const suspendBuyer = async (req, res) => {
  try {
    const { id } = req.params;
    const buyer = await User.findById(id);

    if (!buyer || buyer.role !== 'buyer') {
      return res.status(404).json({ message: 'Buyer not found' });
    }

    buyer.status = buyer.status === 'active' ? 'suspended' : 'active';
    await buyer.save();

    res.json({ message: 'Success', status: buyer.status });
  } catch (error) {
    logger.error('suspendBuyer error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const deleteBuyer = async (req, res) => {
  try {
    const { id } = req.params;
    const buyer = await User.findById(id);

    if (!buyer || buyer.role !== 'buyer') {
      return res.status(404).json({ message: 'Buyer not found' });
    }

    await User.findByIdAndDelete(id);
    // Optionally: delete their orders, cart, etc. (be careful!)

    res.json({ message: 'Buyer deleted permanently' });
  } catch (error) {
    logger.error('deleteBuyer error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  getAllBuyers,
  getBuyerDetails,
  getBuyerOrders,
  suspendBuyer,
  deleteBuyer
};