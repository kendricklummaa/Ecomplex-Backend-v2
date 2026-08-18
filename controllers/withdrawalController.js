const Withdrawal = require("../models/Withdrawal");
const Wallet = require("../models/Wallet");
const User = require("../models/User");
const { sendEmail } = require("../services/emailService");
const logger = require("../middlewares/logger");
const { mongoose } = require("mongoose");


const requestWithdrawal = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const userId = req.user._id;
    const { amount, bankName, bankAccount, bankAccountName, clientRequestId } = req.body;
    const normalizedRequestId =
      clientRequestId || req.headers["x-idempotency-key"] || null;
    const trimmedBankName = typeof bankName === "string" ? bankName.trim() : "";
    const trimmedBankAccount = typeof bankAccount === "string" ? bankAccount.trim() : "";
    const trimmedBankAccountName =
      typeof bankAccountName === "string" ? bankAccountName.trim() : "";

    if (!amount || Number.isNaN(Number(amount))) {
      return res.status(400).json({ message: "Withdrawal amount is required" });
    }

    // Minimum withdrawal check
    if (Number(amount) < 500) {
      return res.status(400).json({ message: "Minimum withdrawal is ₦500" });
    }

    if (!trimmedBankName || !trimmedBankAccount || !trimmedBankAccountName) {
      return res.status(400).json({
        message: "Bank name, account number, and account name are required",
      });
    }

    // Fetch user and wallet
    const user = await User.findById(userId).populate("stores");
    const wallet = await Wallet.findOne({ userId }).session(session);
    if (!wallet) {
      throw new Error("Wallet not found");
    }

    if (normalizedRequestId) {
      const existingWithdrawal = await Withdrawal.findOne({
        userId,
        clientRequestId: normalizedRequestId,
      }).session(session);

      if (existingWithdrawal) {
        await session.abortTransaction();
        return res.status(200).json({
          message: "Withdrawal already processed",
          requestId: existingWithdrawal.requestId,
          status: existingWithdrawal.status,
          amount: existingWithdrawal.amount,
        });
      }
    }

    // ONLY use payoutBalance for withdrawal
    const available = wallet.payoutBalance;

    if (available < Number(amount)) {
      return res.status(400).json({
        message: "Insufficient withdrawable balance",
        available: available,
        requested: amount,
      });
    }

    // Generate unique request ID
    const requestId = `WDR-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    // Deduct ONLY from payoutBalance
    wallet.payoutBalance -= Number(amount);

    // Create withdrawal request
    const withdrawal = await Withdrawal.create(
      [
        {
          requestId,
          clientRequestId: normalizedRequestId,
          userId,
          storeId: user.stores[0]?._id || null,
          amount: Number(amount),
          bankName: trimmedBankName,
          bankAccount: trimmedBankAccount,
          bankAccountName: trimmedBankAccountName,
          source: "payout", 
          status: "pending",
        },
      ],
      { session }
    );

    // Add transaction log
    wallet.transactions.push({
      type: "withdrawal_request",
      amount: -Number(amount),
      withdrawalId: requestId,
      status: "pending",
      storeName: user.stores[0]?.name || "Personal",
    });

    await wallet.save({ session });
    await session.commitTransaction();

    const requesterName =
      `${user.firstName || ""} ${user.lastName || ""}`.trim() ||
      user.email ||
      "User";
    const formattedAmount = new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
    }).format(Number(amount));

    await sendEmail({
      to: "guuzell.ng@gmail.com",
      type: "withdrawalRequested",
      data: {
        requestId,
        requesterName,
        requesterEmail: user.email,
        requesterPhone: user.phoneNumber || "",
        amount: formattedAmount,
        bankName: trimmedBankName,
        bankAccount: trimmedBankAccount,
        bankAccountName: trimmedBankAccountName,
        storeName: user.stores[0]?.name || "",
      },
    }).catch((emailError) => {
      logger.error(
        `Withdrawal admin email failed for ${requestId}: ${emailError.message}`
      );
    });

    res.json({
      message: "Withdrawal request submitted successfully",
      requestId,
      amount,
      status: "pending",
    });
  } catch (error) {
    await session.abortTransaction();
    if (error?.code === 11000 && normalizedRequestId) {
      const existingWithdrawal = await Withdrawal.findOne({
        userId,
        clientRequestId: normalizedRequestId,
      }).lean();

      if (existingWithdrawal) {
        return res.status(200).json({
          message: "Withdrawal already processed",
          requestId: existingWithdrawal.requestId,
          status: existingWithdrawal.status,
          amount: existingWithdrawal.amount,
        });
      }
    }
    logger.error(`Withdrawal request failed: ${error.message} | User: ${req.user?.email || 'unknown'}`);
    res.status(500).json({ message: "Failed to request withdrawal" });
  } finally {
    session.endSession();
  }
};


const getUserWithdrawals = async (req, res) => {
  try {
    const withdrawals = await Withdrawal.find({ userId: req.user._id }).sort({
      createdAt: -1,
    });
    res.json(withdrawals);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch withdrawals" });
  }
};

module.exports = { requestWithdrawal, getUserWithdrawals };
