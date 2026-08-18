const logger = require("../middlewares/logger");
const FraudRisk = require("../models/FraudRisk");
const Transaction = require("../models/Transaction");
const User = require("../models/User");

exports.applyFundingFraudCheck = async (userId, amount, source = "virtual") => {
  const user = await User.findById(userId);
  let risk =
    (await FraudRisk.findOne({ userId })) ||
    (await FraudRisk.create({ userId }));

  const now = new Date();
  const oneHourAgo = new Date(now - 60 * 60 * 1000);
  const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000);

  // Get recent transactions
  const recentTx = await Transaction.find({
    userId,
    type: "deposit",
    createdAt: { $gte: oneHourAgo },
  });

  const totalRecent = recentTx.reduce((sum, tx) => sum + tx.amount, 0) + amount;

  // Rule 1: New user (<3 days) + high funding in first hour
  const accountAgeDays = (now - user.createdAt) / (1000 * 60 * 60 * 24);
  const minutesSinceSignup = (now - user.createdAt) / (1000 * 60);

  if (accountAgeDays < 3 && totalRecent > 100000) {
    risk.riskScore = Math.max(risk.riskScore, 80);
    risk.flags.push("new_user_high_funding");
  }

  // Rule 2: High velocity in 1 hour
  if (totalRecent > 100000) {
    risk.riskScore = Math.max(risk.riskScore, 75);
    risk.flags.push("high_velocity_funding");
  }

  // Rule 3: Funding very soon after signup
  if (minutesSinceSignup < 30 && amount > 20000) {
    risk.riskScore = Math.max(risk.riskScore, 60);
    risk.flags.push("rapid_funding_after_signup");
  }

  // Rule 4: Email funding (higher risk) - narration spoofing
  if (source === "email" && amount > 500000) {
    risk.riskScore = Math.max(risk.riskScore + 20, 40);
    risk.flags.push("email_based_funding");
  }

  risk.metadata.totalFunded = (risk.metadata.totalFunded || 0) + amount;
  risk.metadata.fundingVelocity = totalRecent;
  risk.metadata.signupToFundingMinutes = minutesSinceSignup;
  risk.lastFlaggedAt = now;
  risk.updatedAt = now;

  await risk.save();

  // Auto-suspend if extreme
  if (risk.riskScore >= 90) {
    await User.findByIdAndUpdate(userId, { status: "suspended" });
    logger.warn(`AUTO-SUSPENDED user ${userId} - risk score ${risk.riskScore}`);
  }

  return risk;
};
