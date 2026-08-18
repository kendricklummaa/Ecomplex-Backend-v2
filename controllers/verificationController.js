const Order = require('../models/Order');
const Wallet = require('../models/Wallet');
const User = require('../models/User');
const logger = require('../middlewares/logger');
const mongoose = require('mongoose');
const { sendEmail } = require('../services/emailService');

const verifyOrder = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { orderId, code } = req.body;
    const order = await Order.findOne({ orderId }).session(session);
    if (!order) return res.status(404).json({ message: 'Order not found' });
    if (order.status !== 'delivered') return res.status(400).json({ message: 'Order not delivered yet' });
    if (order.verificationCode !== code) return res.status(400).json({ message: 'Invalid verification code' });

    // Update order status
    order.status = 'completed';
    order.updatedAt = new Date();
    await order.save({ session });

    // Move funds from escrow to withdrawable
    const vendor = await User.findOne({ stores: order.storeId }).session(session);
    const vendorWallet = await Wallet.findOne({ userId: vendor._id }).session(session);
    if (!vendorWallet) throw new Error('Vendor wallet not found');

    vendorWallet.escrowBalance -= order.total;
    vendorWallet.withdrawableBalance += order.total;
    vendorWallet.transactions.push({
      type: 'release',
      amount: order.total,
      orderId: order._id,
      status: 'completed',
    });
    await vendorWallet.save({ session });

    // Send email to vendor and super-admin
    const store = await Store.findById(order.storeId).session(session);
    await sendEmail({
      to: vendor.email,
      type: 'completed',
      data: {
        orderId,
        total: order.total.toLocaleString('en-NG'),
        storeName: store.name,
      },
    });

    const superAdmin = await User.findOne({ role: 'super-admin' }).session(session);
    if (superAdmin) {
      await sendEmail({
        to: superAdmin.email,
        type: 'completed',
        data: {
          orderId,
          total: order.total.toLocaleString('en-NG'),
          storeName: store.name,
          buyerName: `${req.user.firstName} ${req.user.lastName}`,
        },
      });
    }

    await session.commitTransaction();
    res.json({ message: 'Order verified successfully' });
  } catch (error) {
    await session.abortTransaction();
    logger.error(`Verify order failed: ${error.message}`);
    res.status(500).json({ message: 'Failed to verify order' });
  } finally {
    session.endSession();
  }
};

module.exports = { verifyOrder };