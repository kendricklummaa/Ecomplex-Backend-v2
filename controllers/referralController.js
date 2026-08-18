// controllers/referralController.js

const ReferralPartner = require('../models/ReferralPartner');
const User = require('../models/User');

exports.createPartner = async (req, res) => {
  try {
    const { name, slug, commissionRate, ownerId } = req.body;

    if (!name || !slug || !commissionRate || !ownerId) {
      return res.status(400).json({ message: 'name, slug, commissionRate, and ownerId are required' });
    }

    const existing = await ReferralPartner.findOne({ slug: slug.toLowerCase() });
    if (existing) return res.status(400).json({ message: 'Slug already taken' });

    // Check user exists and isn't already a partner
    const owner = await User.findById(ownerId);
    if (!owner) return res.status(404).json({ message: 'User not found' });
    if (owner.role === 'partner') {
      return res.status(400).json({ message: 'This user already owns a referral channel' });
    }

    const partner = await ReferralPartner.create({
      name,
      slug: slug.toLowerCase(),
      commissionRate: Number(commissionRate),
      ownerId,
    });

    // Promote the user to partner role
    await User.findByIdAndUpdate(ownerId, { role: 'partner' });

    res.status(201).json({
      message: 'Referral partner created',
      partner,
      signupLink: `${process.env.FRONTEND_URL}/signup/${slug.toLowerCase()}`,
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// Search users — excludes existing partners so you can't double-assign
exports.searchUsers = async (req, res) => {
    console.log('[searchUsers] query:', req.query.q); 
  try {
    const { q } = req.query;
    if (!q || q.length < 1) return res.json([]);

    const users = await User.find({
      role: { $ne: 'partner' },   // exclude already-partnered users
      $or: [
        { firstName: { $regex: q, $options: 'i' } },
        { lastName: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
      ],
    })
      .select('_id firstName lastName email role')
      .limit(8)
      .lean();

    res.json(users);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getAllPartners = async (req, res) => {
  try {
    const partners = await ReferralPartner.find()
      .populate('ownerId', 'firstName lastName email')
      .sort({ createdAt: -1 })
      .lean();
    res.json(partners);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.togglePartner = async (req, res) => {
  try {
    const partner = await ReferralPartner.findById(req.params.id);
    if (!partner) return res.status(404).json({ message: 'Partner not found' });
    partner.isActive = !partner.isActive;
    await partner.save();
    res.json({ message: `Partner ${partner.isActive ? 'activated' : 'deactivated'}`, partner });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getMyDashboard = async (req, res) => {
  try {
    const partner = await ReferralPartner.findOne({ ownerId: req.user._id }).lean();
    if (!partner) return res.status(404).json({ message: 'No referral partner account found' });
    res.json(partner);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};


// New
// Admin: get single partner detail
exports.getPartnerById = async (req, res) => {
  try {
    const partner = await ReferralPartner.findById(req.params.id)
      .populate('ownerId', 'firstName lastName email phoneNumber')
      .lean();
    if (!partner) return res.status(404).json({ message: 'Partner not found' });
    res.json(partner);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Admin: approve/mark a pending withdrawal as paid
exports.approveWithdrawal = async (req, res) => {
  try {
    const { partnerId, withdrawalId } = req.params;
    const partner = await ReferralPartner.findById(partnerId);
    if (!partner) return res.status(404).json({ message: 'Partner not found' });

    const withdrawal = partner.pendingWithdrawals.id(withdrawalId);
    if (!withdrawal) return res.status(404).json({ message: 'Withdrawal not found' });
    if (withdrawal.status === 'paid') return res.status(400).json({ message: 'Already paid' });

    withdrawal.status = 'paid';
    withdrawal.paidAt = new Date();

    partner.totalWithdrawn += withdrawal.amount;
    partner.transactions.push({
      type: 'withdrawal',
      amount: withdrawal.amount,
      description: `Withdrawal paid — ref #${withdrawalId.toString().slice(-6).toUpperCase()}`,
    });

    await partner.save();
    res.json({ message: 'Withdrawal marked as paid', partner });
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// Partner: save/update bank details
exports.saveBankDetails = async (req, res) => {
  try {
    const { accountName, accountNumber, bankName } = req.body;
    if (!accountName || !accountNumber || !bankName) {
      return res.status(400).json({ message: 'All bank details are required' });
    }
    const partner = await ReferralPartner.findOne({ ownerId: req.user._id });
    if (!partner) return res.status(404).json({ message: 'Partner not found' });

    partner.bankDetails = { accountName, accountNumber, bankName };
    await partner.save();
    res.json({ message: 'Bank details saved', bankDetails: partner.bankDetails });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// Update requestWithdrawal to use pendingWithdrawals instead
exports.requestWithdrawal = async (req, res) => {
  try {
    const { amount } = req.body;
    const partner = await ReferralPartner.findOne({ ownerId: req.user._id });
    if (!partner) return res.status(404).json({ message: 'Partner not found' });
    if (!amount || amount <= 0) return res.status(400).json({ message: 'Invalid amount' });
    if (amount > partner.availableBalance) {
      return res.status(400).json({ message: `Insufficient balance. Available: ₦${partner.availableBalance.toLocaleString()}` });
    }
    if (!partner.bankDetails?.accountNumber) {
      return res.status(400).json({ message: 'Please save your bank details before withdrawing' });
    }

    // Check no pending withdrawal already open
    const hasPending = partner.pendingWithdrawals.some(w => w.status === 'pending');
    if (hasPending) {
      return res.status(400).json({ message: 'You have a pending withdrawal request already' });
    }

    // Deduct immediately from available balance
    partner.availableBalance -= amount;
    partner.pendingWithdrawals.push({ amount, status: 'pending' });

    await partner.save();
    res.json({ message: 'Withdrawal request submitted. Admin will process within 1–2 business days.', newBalance: partner.availableBalance });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};