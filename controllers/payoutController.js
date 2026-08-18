// controllers/payoutController.js
const mongoose = require('mongoose');
const PayoutRequest = require('../models/PayoutRequest');
const Wallet = require('../models/Wallet');
const User = require('../models/User');
const Store = require('../models/Store');
const { sendOrderEmail } = require('../services/emailService');
const logger = require('../middlewares/logger');

const createPayoutRequest = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { amount, bankDetails, orderIds = [], clientRequestId } = req.body;
    const vendorId = req.user._id;
    const normalizedRequestId =
      clientRequestId || req.headers["x-idempotency-key"] || null;

    const vendorWallet = await Wallet.findOne({ userId: vendorId }).session(session);
    if (!vendorWallet) throw new Error('Wallet not found');
    if (vendorWallet.payoutBalance < amount) {
      throw new Error('Insufficient earnings. You can only withdraw money from completed sales.');
    }

    if (normalizedRequestId) {
      const existingPayout = await PayoutRequest.findOne({
        vendorId,
        clientRequestId: normalizedRequestId,
      }).session(session);

      if (existingPayout) {
        await session.abortTransaction();
        return res.status(200).json(existingPayout);
      }
    }

    const store = await Store.findOne({ vendorId }).session(session);
    if (!store) throw new Error('Store not found');

    const payoutRequest = await PayoutRequest.create([{
      vendorId,
      storeId: store._id,
      amount,
      bankDetails,
      orderIds,
      clientRequestId: normalizedRequestId,
      status: 'pending',
    }], { session });

    // Deduct ONLY from payoutBalance (earnings)
    vendorWallet.payoutBalance -= amount;

    vendorWallet.transactions.push({
      type: 'withdrawal_request',
      amount: -amount,
      status: 'pending',
      storeName: store.name,
      description: 'Payout request created',
      orderIds,
    });

    await vendorWallet.save({ session });
    await session.commitTransaction();

    res.json(payoutRequest[0]);
  } catch (error) {
    await session.abortTransaction();
    if (error?.code === 11000 && normalizedRequestId) {
      const existingPayout = await PayoutRequest.findOne({
        vendorId,
        clientRequestId: normalizedRequestId,
      }).lean();

      if (existingPayout) {
        return res.status(200).json(existingPayout);
      }
    }
    logger.error(`Create payout request failed: ${error.message}`);
    res.status(400).json({ message: error.message });
  } finally {
    session.endSession();
  }
};

const confirmPayout = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { requestId } = req.params;
    const payoutRequest = await PayoutRequest.findById(requestId)
      .populate('vendorId', 'email firstName lastName')
      .populate('storeId', 'name')
      .session(session);

    if (!payoutRequest) return res.status(404).json({ message: 'Request not found' });
    if (payoutRequest.status !== 'pending') return res.status(400).json({ message: 'Already processed' });

    const vendorWallet = await Wallet.findOne({ userId: payoutRequest.vendorId._id }).session(session);

    // Already deducted from payoutBalance when request was created
    // Now just logging out the final withdrawal
    vendorWallet.transactions.push({
      type: 'withdrawal',
      amount: -payoutRequest.amount,
      status: 'completed',
      storeName: payoutRequest.storeId.name,
      description: 'Payout completed by admin',
    });

    payoutRequest.status = 'completed';
    payoutRequest.paidAt = new Date();
    await payoutRequest.save({ session });
    await vendorWallet.save({ session });

    // EMAIL 
    await sendOrderEmail({
      to: payoutRequest.vendorId.email,
      type: 'payoutConfirmation',
      data: {
        amount: payoutRequest.amount.toLocaleString('en-NG', { style: 'currency', currency: 'NGN' }),
        bank: payoutRequest.bankDetails.bank,
        accountNumber: payoutRequest.bankDetails.accountNumber,
        accountName: payoutRequest.bankDetails.accountName,
        orderIds: payoutRequest.orderIds.length > 0 ? payoutRequest.orderIds.join(', ') : 'N/A',
        date: new Date().toLocaleString('en-NG'),
      },
    });

    await session.commitTransaction();
    res.json({ message: 'Payout confirmed and paid' });
  } catch (error) {
    await session.abortTransaction();
    logger.error(`Confirm payout failed: ${error.message}`);
    res.status(500).json({ message: error.message || 'Failed to confirm payout' });
  } finally {
    session.endSession();
  }
};

const getVendorPayoutRequests = async (req, res) => {
  try {
    const requests = await PayoutRequest.find()
      .populate('vendorId', 'firstName lastName email')
      .populate('storeId', 'name')
      .sort({ createdAt: -1 });

    res.json(requests.map(r => ({
      ...r._doc,
      vendorName: `${r.vendorId.firstName} ${r.vendorId.lastName}`,
      storeName: r.storeId.name,
    })));
  } catch (error) {
    logger.error(`Get payout requests failed: ${error.message}`);
    res.status(500).json({ message: 'Failed to fetch requests' });
  }
};

module.exports = {
  createPayoutRequest,
  confirmPayout,
  getVendorPayoutRequests,
};


