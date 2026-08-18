const User = require("../models/User");
const logger = require("../middlewares/logger");

// GET /api/users/profile
const getProfile = async (req, res) => {
  const { email, uid } = req.user || {};

  if (!email || !uid) {
    logger.warn({
      message: "Invalid token data: Email or UID not found.",
      ip: req.clientIp,
    });
    return res
      .status(400)
      .json({ message: "Invalid token data: Email or UID not found." });
  }

  try {
    const user = await User.findOne({ email: email.toLowerCase().trim(), uid })
      .populate("walletId")
      .select("-password");
    if (!user) {
      logger.warn({
        message: "User not found in database.",
        email,
        uid,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "User not found in database." });
    }

    res.status(200).json({
      message: "User profile retrieved successfully.",
      user: {
        _id: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        uid: user.uid,
        phoneNumber: user.phoneNumber,
        phoneVerified: user.phoneVerified,
        gender: user.gender,
        isAdmin: user.isAdmin || false,
        role: user.role,
        country: user.country,
        state: user.state,
        createdAt: user.createdAt,
        walletId: user.walletId,
          subscriptionPlan: user.subscriptionPlan,
        subscriptionExpiresAt: user.subscriptionExpiresAt,
         isNewUser: user.isNewUser,
      },
    });
  } catch (error) {
    logger.error({
      message: "Error retrieving profile",
      error: error.message,
      ip: req.clientIp,
    });
    res
      .status(500)
      .json({ message: "Error retrieving profile", error: error.message });
  }
};

// NEW: Update Phone Number
  const updatePhoneNumber = async (req, res) => {
  const { phoneNumber } = req.body;
  const { uid } = req.user;

  if (!phoneNumber) {
    return res.status(400).json({ message: "Phone number is required" });
  }

  // Validate Nigerian phone number
  const phoneRegex = /^(?:\+234|0)([789][01])\d{8}$/;
  if (!phoneRegex.test(phoneNumber.trim())) {
    return res.status(400).json({ message: "Invalid Nigerian phone number format" });
  }

  try {
    const user = await User.findOneAndUpdate(
      { uid },
      { $set: { phoneNumber: phoneNumber.trim() } },
      { new: true }
    ).select("phoneNumber");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    logger.info({
      message: "Phone number updated",
      uid,
      phoneNumber: user.phoneNumber,
      ip: req.clientIp,
    });

    res.json({
      message: "Phone number updated successfully",
      phoneNumber: user.phoneNumber,
    });
  } catch (error) {
    logger.error({
      message: "Error updating phone number",
      error: error.message,
      uid,
      ip: req.clientIp,
    });
    res.status(500).json({ message: "Failed to update phone number" });
  }
};
module.exports = {
  getProfile,
  updatePhoneNumber, 
};


