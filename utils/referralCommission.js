const ReferralPartner = require('../models/ReferralPartner');
const User = require('../models/User');

/**
 * Credit referral partner commission from a platform fee.
 * Call this after every successful order/invoice payment.
 * 
 * @param {ObjectId} buyerId - The user who made the purchase
 * @param {Number} platformFee - The admin fee collected
 * @param {ObjectId} orderId - The order ID for tracking
 * @param {String} description - Human-readable description
 */
const creditReferralCommission = async (buyerId, platformFee, orderId, description = '') => {
  try {
    // Find buyer's referral partner
    const buyer = await User.findById(buyerId).select('referralPartnerId').lean();
    if (!buyer?.referralPartnerId) return; // not a referred user

    const partner = await ReferralPartner.findById(buyer.referralPartnerId);
    if (!partner || !partner.isActive) return;

    const commission = Math.floor(platformFee * (partner.commissionRate / 100));
    if (commission <= 0) return;

    partner.availableBalance += commission;
    partner.totalEarned += commission;
    partner.transactions.push({
      type: 'credit',
      amount: commission,
      description: description || `Commission from order`,
      orderId,
      memberId: buyerId,
    });

    await partner.save();

    console.log(`[Referral] Credited ₦${commission} to partner "${partner.name}" (${partner.commissionRate}% of ₦${platformFee})`);
  } catch (err) {
    // Never let referral errors break the main order flow
    console.error('[Referral] Commission credit failed:', err.message);
  }
};

module.exports = { creditReferralCommission };