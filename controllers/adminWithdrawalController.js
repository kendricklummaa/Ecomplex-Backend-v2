const Withdrawal = require("../models/Withdrawal");
const Wallet = require("../models/Wallet");
const User = require("../models/User");
const FraudRisk = require("../models/FraudRisk");
const { sendEmail } = require("../services/emailService");
const logger = require("../middlewares/logger");
const { mongoose } = require("mongoose");

const getAdminSummary = async (req, res) => {
  try {
    const summary = await Wallet.aggregate([
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: "$user" },
      {
        $group: {
          _id: null,
          usersTopUpBalance: { $sum: "$balance" },
          vendorPayoutBalance: {
            $sum: {
              $cond: [{ $eq: ["$user.role", "vendor"] }, "$payoutBalance", 0],
            },
          },
        },
      },
    ]);

    res.json({
      usersTopUpBalance: summary[0]?.usersTopUpBalance || 0,
      vendorPayoutBalance: summary[0]?.vendorPayoutBalance || 0,
    });
  } catch (error) {
    logger.error(error.message);
    res.status(500).json({ message: "Failed to fetch summary" });
  }
};

const getPlatformWalletSummary = async (req, res) => {
  try {
    const summary = await Wallet.aggregate([
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: "$user" },
      {
        $group: {
          _id: null,
          totalEscrow: {
            $sum: {
              $cond: [{ $eq: ["$user.role", "vendor"] }, "$escrowBalance", 0],
            },
          },
          totalReleasedEarnings: {
            $sum: {
              $cond: [{ $eq: ["$user.role", "vendor"] }, "$payoutBalance", 0],
            },
          },
          totalVendorTopUp: {
            $sum: {
              $cond: [{ $eq: ["$user.role", "vendor"] }, "$balance", 0],
            },
          },
          totalBuyerBalance: {
            $sum: {
              $cond: [{ $eq: ["$user.role", "buyer"] }, "$balance", 0],
            },
          },
          platformBalance: {
            $sum: {
              $cond: [{ $eq: ["$user.role", "super-admin"] }, "$balance", 0],
            },
          },
        },
      },
    ]);

    res.json({
      totalVendorEscrow: summary[0]?.totalEscrow || 0,
      totalVendorEarnings: summary[0]?.totalReleasedEarnings || 0,
      totalVendorTopUp: summary[0]?.totalVendorTopUp || 0,
      totalVendorWithdrawable: summary[0]?.totalReleasedEarnings || 0,
      totalBuyerBalance: summary[0]?.totalBuyerBalance || 0,
      platformBalance: summary[0]?.platformBalance || 0,
    });
  } catch (error) {
    logger.error(`getPlatformWalletSummary error: ${error.message}`);
    res.status(500).json({ message: "Failed to fetch summary" });
  }
};

const getPendingWithdrawals = async (req, res) => {
  try {
    const withdrawals = await Withdrawal.find({ status: "pending" })
      .select("requestId amount bankName bankAccount bankAccountName status adminNote createdAt userId storeId")
      .populate("userId", "firstName lastName email role")
      .populate("storeId", "name")
      .sort({ createdAt: -1 })
      .lean();

    res.json(
      withdrawals.map((w) => ({
        ...w,
        userName: `${w.userId.firstName} ${w.userId.lastName}`,
        userRole: w.userId.role,
        storeName: w.storeId?.name || "N/A",
      }))
    );
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch withdrawals" });
  }
};

const markPaid = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const withdrawal = await Withdrawal.findOneAndUpdate(
      { _id: id, status: "pending" },
      { $set: { status: "paid" } },
      { new: true, session }
    );
    if (!withdrawal) {
      const existing = await Withdrawal.findById(id).select("status").lean();
      if (existing?.status === "paid") {
        await session.abortTransaction();
        return res.json({ message: "Marked as paid" });
      }
      return res.status(400).json({ message: "Invalid request" });
    }

    const wallet = await Wallet.findOne({ userId: withdrawal.userId }).session(session);
    if (!wallet) {
      throw new Error("Wallet not found");
    }

    wallet.transactions.push({
      type: "withdrawal",
      amount: -withdrawal.amount,
      withdrawalId: withdrawal.requestId,
      status: "completed",
    });
    await wallet.save({ session });

    const user = await User.findById(withdrawal.userId).select("email").session(session);
    await sendEmail({
      to: user.email,
      type: "withdrawalPaid",
      data: {
        amount: withdrawal.amount.toLocaleString("en-NG", {
          style: "currency",
          currency: "NGN",
        }),
        bankName: withdrawal.bankName,
        accountNumber: withdrawal.bankAccount,
      },
    });

    await session.commitTransaction();
    res.json({ message: "Marked as paid" });
  } catch (error) {
    await session.abortTransaction();
    res.status(500).json({ message: "Failed to mark paid" });
  } finally {
    session.endSession();
  }
};

const rejectWithdrawal = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const { id } = req.params;
    const { note } = req.body;

    if (!note || note.trim() === "") {
      return res.status(400).json({ message: "Rejection note is required" });
    }

    const withdrawal = await Withdrawal.findOneAndUpdate(
      { _id: id, status: "pending" },
      { $set: { status: "rejected", adminNote: note } },
      { new: true, session }
    )
      .populate("userId", "firstName lastName email")
      .session(session);

    if (!withdrawal) {
      const existing = await Withdrawal.findById(id).select("status").lean();
      if (existing?.status === "rejected") {
        await session.abortTransaction();
        return res.json({ message: "Withdrawal rejected and refunded" });
      }
      return res.status(400).json({ message: "Invalid withdrawal" });
    }

    const wallet = await Wallet.findOne({
      userId: withdrawal.userId._id,
    }).session(session);
    if (!wallet) throw new Error("Wallet not found");

    wallet.payoutBalance += withdrawal.amount;
    wallet.transactions.push({
      type: "withdrawal",
      amount: withdrawal.amount,
      withdrawalId: withdrawal.requestId,
      status: "failed",
      description: `Rejected: ${note}`,
    });

    await wallet.save({ session });

    await sendEmail({
      to: withdrawal.userId.email,
      type: "withdrawalRejected",
      data: {
        amount: withdrawal.amount,
        note,
      },
    });

    await session.commitTransaction();
    res.json({ message: "Withdrawal rejected and refunded" });
  } catch (error) {
    await session.abortTransaction();
    console.error("Reject withdrawal error:", error.message);
    res.status(500).json({ message: error.message || "Failed to reject" });
  } finally {
    session.endSession();
  }
};

const getHighRiskUsers = async (req, res) => {
  const risky = await FraudRisk.find({
    riskScore: { $gte: 60 },
  })
    .populate("userId", "email phoneNumber createdAt status")
    .sort({ riskScore: -1 });

  res.json(risky);
};

module.exports = {
  getAdminSummary,
  getPendingWithdrawals,
  markPaid,
  rejectWithdrawal,
  getPlatformWalletSummary,
  getHighRiskUsers,
};
