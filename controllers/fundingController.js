
const ServiceAccount = require("../models/ServiceAccount");
const User = require("../models/User");
0;

exports.getServiceAccount = async (req, res) => {
  try {
    const userId = req.user._id;

    const user = await User.findById(userId).select(
      "uid email currentFundingCode fundingCodeExpires"
    );
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const serviceAccount = await ServiceAccount.findOne({ isActive: true });
    if (!serviceAccount) {
      return res
        .status(404)
        .json({ message: "Moniepoint funding account not configured" });
    }

    const now = Date.now();
    let fundingCode = user.currentFundingCode;
    let expiresAt = user.fundingCodeExpires;

    // === GENERATE ONLY IF MISSING OR EXPIRED ===
    if (!fundingCode || !expiresAt || new Date(expiresAt).getTime() <= now) {
      const generateCode = () => {
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let code = "";
        for (let i = 0; i < 8; i++) {
          code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return code;
      };

      fundingCode = generateCode();
      expiresAt = new Date(now + 30 * 60 * 1000);

      user.currentFundingCode = fundingCode;
      user.fundingCodeExpires = expiresAt;
      await user.save();
    }

    // === RESPONSE ===
    res.json({
      success: true,
      fundingInstructions:
        "Transfer any amount to the account below and include your unique funding code in the narration/description.",
      fundingCode,
      codeExpiresIn: `${Math.ceil(
        (new Date(expiresAt).getTime() - now) / 60000
      )} minutes`,
      serviceAccount: {
        bankName: serviceAccount.bankName,
        accountNumber: serviceAccount.accountNumber,
        accountName: serviceAccount.accountName,
      },
      tip: `Put exactly this in narration: ${fundingCode}`,
      warning: "This code expires in 30 minutes.",
    });
  } catch (error) {
    console.error("Error fetching service account:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// Create or update the Moniepoint service account (admin only)
exports.manageServiceAccount = async (req, res) => {
  try {
    const {
      bankName,
      accountNumber,
      accountName,
      isActive = true,
      description,
    } = req.body;

    if (!accountNumber || !accountName) {
      return res.status(400).json({
        message: "accountNumber and accountName are required",
      });
    }

    // Upsert: Update if exists (by accountNumber), otherwise create new
    const updatedAccount = await ServiceAccount.findOneAndUpdate(
      { accountNumber: accountNumber.trim() },
      {
        bankName: bankName || "Moniepoint",
        accountNumber: accountNumber.trim(),
        accountName: accountName.trim(),
        isActive,
        description: description?.trim() || "Moniepoint funding account",
      },
      {
        new: true, // return updated document
        upsert: true, // create if doesn't exist
        setDefaultsOnInsert: true,
      }
    );

    res.status(200).json({
      success: true,
      message: updatedAccount.wasNew
        ? "Moniepoint service account created"
        : "Moniepoint service account updated",
      account: {
        bankName: updatedAccount.bankName,
        accountNumber: updatedAccount.accountNumber,
        accountName: updatedAccount.accountName,
        isActive: updatedAccount.isActive,
        description: updatedAccount.description,
      },
    });
  } catch (error) {
    console.error("Error managing Moniepoint account:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.listServiceAccounts = async (req, res) => {
  try {
    const accounts = await ServiceAccount.find().sort({
      createdAt: -1,
    });
    res.json({ accounts });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};
