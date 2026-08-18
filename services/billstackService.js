const axios = require("axios");
const VirtualAccount = require("../models/VirtualAccount");
const Wallet = require("../models/Wallet");
const Transaction = require("../models/Transaction");
const User = require("../models/User");
const crypto = require("crypto");
const generateBankReference = require("../utils/generateRef");
const { logger } = require("../middlewares/logger");

const createVirtualAccount = async (userId, specificBank = null) => {
  try {
    // Check for existing active account
    const existing = await VirtualAccount.findOne({ userId, status: "active" });
    if (existing) {
      logger.info(
        `Returning existing virtual account for user ${userId}: ${existing.accountNumber}`
      );
      return existing;
    }

    // Delete any failed accounts to allow retry
    await VirtualAccount.deleteOne({ userId, status: "failed" });

    const user = await User.findById(userId);
    if (!user) throw new Error("User not found");

    const { email, phoneNumber, firstName, lastName } = user;
    if (!phoneNumber) throw new Error("User phone number is required");

    // Normalize phone number to +234 format
    const phoneRegex = /^(?:\+234|0)(?:70|80|81|90|91)\d{8}$/;
    if (!phoneRegex.test(phoneNumber)) {
      throw new Error("Invalid Nigerian phone number");
    }
    const normalizedPhone = phoneNumber.startsWith("+234")
      ? phoneNumber
      : `+234${phoneNumber.slice(1)}`;

    // Map internal bank names to Billstack API bank codes
    const bankMap = {
      PalmPay: "PALMPAY", // Adjust based on Billstack API requirements
      "SafeHaven Bank": "SAFEHAVEN", // Matches successful record
    };
    const banks = specificBank ? [specificBank] : ["PalmPay", "SafeHaven Bank"];

    for (const bank of banks) {
      try {
        const reference = generateBankReference();
        const payload = {
          reference,
          email,
          phone: normalizedPhone,
          firstName: firstName || "Unknown",
          lastName: lastName || "Unknown",
          bank: bankMap[bank],
        };

        const response = await axios.post(
          `${process.env.BILLSTACK_BASE_URL}/thirdparty/generateVirtualAccount/`,
          payload,
          {
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.BILLSTACK_API_KEY}`,
            },
            timeout: 10000,
          }
        );

        if (!response.data.status || !response.data.data?.account?.[0]) {
          throw new Error(
            response.data.message || "Failed to reserve virtual account"
          );
        }

        const account = response.data.data.account[0];
        const virtualAccount = await VirtualAccount.create({
          userId,
          accountNumber: account.account_number,
          accountName: account.account_name,
          bankName: bank, // Store display name (PalmPay or SafeHaven Bank)
          accountReference: response.data.data.reference,
          status: "active",
          createdAt: new Date(account.created_at || Date.now()),
        });

        logger.info(
          `Virtual account created for user ${userId}: ${account.account_number} (${bank})`
        );
        return virtualAccount;
      } catch (error) {
        logger.warn(
          `Failed to create ${bank} account for user ${userId}: ${error.message}`,
          {
            response: error.response?.data,
          }
        );
        if (bank === banks[banks.length - 1]) {
          const virtualAccount = await VirtualAccount.create({
            userId,
            status: "failed",
            bankName: bank,
          });
          logger.error(`All bank attempts failed for user ${userId}`);
          return virtualAccount;
        }
      }
    }
  } catch (error) {
    logger.error(
      `Virtual account creation failed for user ${userId}: ${error.message}`
    );
    throw new Error("Virtual account creation failed");
  }
};

const getVirtualAccount = async (userId) => {
  const existing = await VirtualAccount.findOne({ userId });
  if (existing && existing.status === "active") {
    return existing;
  }
  // Prevent excessive retries (within 5 minutes)
  if (
    existing &&
    existing.status === "failed" &&
    Date.now() - existing.createdAt.getTime() < 5 * 60 * 1000
  ) {
    logger.warn(`Skipping retry for user ${userId}: recent failed attempt`);
    return existing;
  }
  return await createVirtualAccount(userId);
};

// const handleBillstackWebhook = async (req, res) => {
//   try {
//     const WEBHOOK_SECRET =
//       process.env.BILLSTACK_WEBHOOK_SECRET || process.env.BILLSTACK_API_KEY;
//     const headerSig = req.get("x-wiaxy-signature");
//     if (!headerSig) {
//       logger.error("Missing signature header");
//       return res.status(400).send("Missing signature");
//     }

//     const expected = crypto
//       .createHmac("sha256", WEBHOOK_SECRET)
//       .update(JSON.stringify(req.body))
//       .digest("hex");
//     if (headerSig !== expected) {
//       logger.error(
//         `Invalid signature. Got: ${headerSig}, Expected: ${expected}`
//       );
//       return res.status(401).send("Invalid signature");
//     }

//     const payload = req.body;
//     if (!payload.event || !payload.data) {
//       logger.error("Invalid payload structure", payload);
//       return res.status(400).send("Invalid payload");
//     }

//     if (
//       payload.event === "PAYMENT_NOTIFICATION" ||
//       payload.event === "PAYMENT_NOTIFIFICATION"
//     ) {
//       const dt = payload.data;
//       if (dt.type !== "RESERVED_ACCOUNT_TRANSACTION") {
//         logger.info(`Ignoring non-reserved account event: ${dt.type}`);
//         return res.status(200).json({ status: "ignored" });
//       }

//       const amount = parseFloat(dt.amount);
//       const accountNumber = dt.account?.account_number;
//       const reference = dt.reference;
//       if (!accountNumber || isNaN(amount) || !reference) {
//         logger.error(
//           `Invalid payment data: accountNumber=${accountNumber}, amount=${dt.amount}, reference=${reference}`
//         );
//         return res.status(400).json({ error: "Invalid payment data" });
//       }

//       const virtualAccount = await VirtualAccount.findOne({
//         accountNumber,
//         status: "active",
//       });
//       if (!virtualAccount) {
//         logger.error(
//           `No active virtual account found for account number: ${accountNumber}`
//         );
//         return res.status(400).json({ error: "Virtual account not found" });
//       }

//       const wallet = await Wallet.findOne({ userId: virtualAccount.userId });
//       if (!wallet) {
//         logger.error(`No wallet found for user: ${virtualAccount.userId}`);
//         return res.status(400).json({ error: "Wallet not found" });
//       }

//       const existingTransaction = await Transaction.findOne({ reference });
//       if (existingTransaction) {
//         logger.warn(`Duplicate transaction detected: ${reference}`);
//         return res.status(200).json({ status: "ignored" });
//       }

//       wallet.balance += amount;
//       wallet.updatedAt = new Date();
//       await wallet.save();

//       const transaction = await Transaction.create({
//         userId: virtualAccount.userId,
//         type: "deposit",
//         amount,
//         status: "completed",
//         reference,
//         createdAt: new Date(dt.created_at || Date.now()),
//       });

//       wallet.transactions.push(transaction._id);
//       await wallet.save();

//       logger.info(
//         `Wallet updated for user ${virtualAccount.userId}: +₦${amount}, Transaction ID: ${transaction._id}`
//       );
//       return res.status(200).json({ status: "success" });
//     }

//     logger.info(`Ignoring unhandled event: ${payload.event}`);
//     return res.status(200).json({ status: "ignored" });
//   } catch (error) {
//     logger.error(`Webhook processing failed: ${error.message}`);
//     return res.status(500).json({ error: "Webhook processing failed" });
//   }
// };

module.exports = {
  createVirtualAccount,
  getVirtualAccount,
};
