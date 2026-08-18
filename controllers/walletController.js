const Wallet = require("../models/Wallet");
const VirtualAccount = require("../models/VirtualAccount");
const {
  getVirtualAccount,
  createVirtualAccount,
} = require("../services/billstackService");
const logger = require("../middlewares/logger");

const getWallet = async (req, res) => {
  try {
    const userId = req.user._id;
    let wallet = await Wallet.findOne({ userId });
    if (!wallet) {
      wallet = await Wallet.create({ userId });
      logger.info(`Created new wallet for user ${userId}`);
    }

    let virtualAccount = null;
    try {
      virtualAccount = await getVirtualAccount(userId);
    } catch (vaError) {
      // logger.warn(
      //   `Failed to fetch virtual account for user ${userId}: ${vaError.message}`
      // );
      // Continue without virtualAccount
    }

    res.json({ wallet, virtualAccount });
  } catch (error) {
    logger.error(
      `Get wallet failed for user ${req.user._id}: ${error.message}`
    );
    res.status(500).json({ message: "Failed to fetch wallet" });
  }
};

const retryBankAccount = async (req, res) => {
  try {
    const userId = req.user._id;
    const { bank } = req.body;
    if (!["PalmPay", "SafeHaven Bank"].includes(bank)) {
      return res
        .status(400)
        .json({ message: "Invalid bank. Must be PalmPay or SafeHaven Bank" });
    }

    const virtualAccount = await createVirtualAccount(userId, bank);
    res.json({ virtualAccount });
  } catch (error) {
    logger.error(
      `Retry bank account failed for user ${req.user._id}: ${error.message}`
    );
    res.status(500).json({ message: "Failed to retry bank account" });
  }
};

const getAllTransactions = async (req, res) => {
  try {
    // 1. Pull ALL wallets + needed refs
    const wallets = await Wallet.find({})
      .populate({
        path: "userId",
        select: "email firstName lastName role",
      })
      .populate({
        path: "transactions.orderId",
        select: "orderId",
      })
      .select("transactions userId")
      .lean();

    // 2. Flatten into one big array
    const allTx = [];

    wallets.forEach((wallet) => {
      wallet.transactions.forEach((tx) => {
        allTx.push({
          _id: tx._id,
          type: tx.type,
          amount: tx.amount,
          orderId: tx.orderId?._id || null,
          orderNumber: tx.orderId?.orderId || null, // human‑readable ORD‑…
          storeName: tx.storeName || null,
          status: tx.status,
          createdAt: tx.createdAt,
          user: {
            _id: wallet.userId?._id,
            email: wallet.userId?.email || "system",
            name:
              `${wallet.userId?.firstName || ""} ${
                wallet.userId?.lastName || ""
              }`.trim() || "System",
            role: wallet.userId?.role || "unknown",
          },
        });
      });
    });

    // 3. Sort newest first (same as frontend)
    allTx.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json(allTx);
  } catch (err) {
    logger.error(`getAllTransactions error: ${err.message}`);
    res.status(500).json({ message: "Failed to fetch transactions" });
  }
};

module.exports = { getWallet, retryBankAccount, getAllTransactions };
