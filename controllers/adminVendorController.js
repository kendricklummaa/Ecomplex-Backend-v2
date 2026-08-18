// backend/controllers/adminVendorController.js
const User = require('../models/User');
const Store = require('../models/Store');
const Order = require('../models/Order');
const logger = require('../middlewares/logger');

const getAllVendors = async (req, res) => {
  try {
    const vendors = await User.find({ role: 'vendor' })
      .select('firstName lastName email status lastActive stores')
      .lean();

    const vendorsWithCount = vendors.map(v => ({
      _id: v._id,
      firstName: v.firstName,
      lastName: v.lastName,
      email: v.email,
      status: v.status,
      lastActive: v.lastActive,
      storeCount: v.stores?.length || 0
    }));

    res.json(vendorsWithCount);
  } catch (error) {
    logger.error('getAllVendors error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const getVendorDetails = async (req, res) => {
  try {
    const { id } = req.params;

    const vendor = await User.findById(id)
      .populate({
        path: 'stores',
        select: 'name description status category subdomain images'
      })
      .lean();

    if (!vendor || vendor.role !== 'vendor') {
      return res.status(404).json({ message: 'Vendor not found' });
    }

    res.json(vendor);
  } catch (error) {
    logger.error('getVendorDetails error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const suspendVendor = async (req, res) => {
  try {
    const { id } = req.params;
    const vendor = await User.findById(id);
    if (!vendor || vendor.role !== 'vendor') {
      return res.status(404).json({ message: 'Vendor not found' });
    }

    vendor.status = vendor.status === 'active' ? 'suspended' : 'active';
    await vendor.save();

    res.json({ message: 'Success', status: vendor.status });
  } catch (error) {
    logger.error('suspendVendor error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const deleteVendor = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const vendor = await User.findById(id).session(session);
    if (!vendor || vendor.role !== 'vendor') {
      await session.abortTransaction();
      return res.status(404).json({ message: 'Vendor not found' });
    }

    // Delete all stores and their products
    for (const storeId of vendor.stores) {
      await Store.findByIdAndDelete(storeId).session(session);
      await Product.deleteMany({ store: storeId }).session(session);
    }

    await User.findByIdAndDelete(id).session(session);
    await session.commitTransaction();

    res.json({ message: 'Vendor and all data deleted' });
  } catch (error) {
    await session.abortTransaction();
    logger.error('deleteVendor error:', error);
    res.status(500).json({ message: 'Server error' });
  } finally {
    session.endSession();
  }
};

const getVendorActivity = async (req, res) => {
  try {
    const { id } = req.params;

    const vendor = await User.findOne({ 
      _id: id, 
      role: 'vendor' 
    }).select('stores');

    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }

    const orders = await Order.find({ 
      storeId: { $in: vendor.stores || [] } 
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('orderId total status createdAt')
      .lean();

    res.json(orders);
  } catch (error) {
    logger.error('getVendorActivity error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// const getVendorActivity = async (req, res) => {
//   try {
//     const { id } = req.params;
//     const vendor = await User.findById(id).select('stores');
//     if (!vendor || vendor.role !== 'vendor') {
//       return res.status(404).json({ message: 'Vendor not found' });
//     }

//     const orders = await Order.find({ storeId: { $in: vendor.stores || [] } })
//       .sort({ createdAt: -1 })
//       .limit(5)
//       .select('orderId total status createdAt')
//       .lean();

//     res.json(orders);
//   } catch (error) {
//     logger.error('getVendorActivity error:', error);
//     res.status(500).json({ message: 'Server error' });
//   }
// };

module.exports = {
  getAllVendors,
  getVendorDetails,
  suspendVendor,
  deleteVendor,
  getVendorActivity
};