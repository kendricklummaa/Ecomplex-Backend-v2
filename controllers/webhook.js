const mongoose = require("mongoose");
const crypto = require("crypto");
const VirtualAccount = require("../models/VirtualAccount");
const Wallet = require("../models/Wallet");
const Transaction = require("../models/Transaction");
const logger = require("../middlewares/logger");
const { simpleParser } = require("mailparser");
const User = require("../models/User");
const PendingFunding = require("../models/PendingFunding");
const requestIp = require("request-ip");
const { applyFundingFraudCheck } = require("../utils/fraudCheck");

const WEBHOOK_SECRET = process.env.FORWARD_EMAIL_WEBHOOK_SECRET;
const FORWARD_EMAIL_IPS_URL = "https://forwardemail.net/ips";

// IP Cache
let cachedIPs = [];
let cacheTime = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function getAllowedIPs() {
  const now = Date.now();
  if (cachedIPs.length && now - cacheTime < CACHE_TTL) return cachedIPs;

  try {
    const res = await fetch(FORWARD_EMAIL_IPS_URL);
    if (!res.ok) throw new Error("Failed to fetch IP list");
    const text = await res.text();
    cachedIPs = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    cacheTime = now;
    return cachedIPs;
  } catch (err) {
    console.error("Failed to fetch ForwardEmail IPs:", err.message);
    return [];
  }
}

exports.handleBillstackWebhook = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const WEBHOOK_SECRET =
      process.env.BILLSTACK_WEBHOOK_SECRET || process.env.BILLSTACK_API_KEY;

    const headerSig = req.get("x-wiaxy-signature");
    if (!headerSig) {
      logger.error("Missing signature header");
      return res.status(400).send("Missing signature");
    }

    const expected = crypto
      .createHmac("sha256", WEBHOOK_SECRET)
      .update(JSON.stringify(req.body))
      .digest("hex");

    if (headerSig !== expected) {
      logger.error(`Invalid signature. Got: ${headerSig}`);
      return res.status(401).send("Invalid signature");
    }

    const payload = req.body;
    if (!payload.event || !payload.data) {
      logger.error("Invalid payload structure", payload);
      return res.status(400).send("Invalid payload");
    }

    if (
      payload.event !== "PAYMENT_NOTIFICATION" &&
      payload.event !== "PAYMENT_NOTIFIFICATION"
    ) {
      logger.info(`Ignoring unhandled event: ${payload.event}`);
      return res.status(200).json({ status: "ignored" });
    }

    const dt = payload.data;
    if (dt.type !== "RESERVED_ACCOUNT_TRANSACTION") {
      logger.info(`Ignoring non-reserved account event: ${dt.type}`);
      return res.status(200).json({ status: "ignored" });
    }

    const amount = Number(dt.amount);
    const accountNumber = dt.account?.account_number;
    const reference = dt.reference;

    if (!accountNumber || !reference || !Number.isFinite(amount)) {
      logger.error("Invalid payment data", {
        accountNumber,
        amount,
        reference,
      });
      return res.status(400).json({ error: "Invalid payment data" });
    }

    // 🔒 Start transaction
    await session.withTransaction(async () => {
      // 1️⃣ Ensure idempotency (VERY IMPORTANT)
      const existingTx = await Transaction.findOne({ reference }).session(
        session,
      );
      if (existingTx) {
        logger.warn(`Duplicate transaction ignored: ${reference}`);
        throw new Error("DUPLICATE_TX");
      }

      // 2️⃣ Lock virtual account
      const virtualAccount = await VirtualAccount.findOne(
        { accountNumber, status: "active" },
        null,
        { session },
      );

      if (!virtualAccount) {
        logger.error(`Virtual account not found: ${accountNumber}`);
        throw new Error("VIRTUAL_ACCOUNT_NOT_FOUND");
      }

      // 3️⃣ Lock wallet document
      const wallet = await Wallet.findOne(
        { userId: virtualAccount.userId },
        null,
        { session },
      );

      if (!wallet) {
        wallet = await Wallet.create(
          [
            {
              userId: virtualAccount.userId,
              balance: 0,
              escrowBalance: 0,
              payoutBalance: 0,
            },
          ],
          { session },
        )[0];
      }

      // 4️⃣ Create transaction record
      const transaction = await Transaction.create(
        [
          {
            userId: virtualAccount.userId,
            walletId: wallet._id,
            type: "deposit",
            amount,
            status: "completed",
            reference,
          },
        ],
        { session },
      );

      // 5️⃣ Atomically update wallet
      wallet.balance += amount;
      await applyFundingFraudCheck(virtualAccount.userId, amount, "virtual");
      wallet.updatedAt = new Date();

      await wallet.save({ session });

      logger.info(
        `Wallet credited: user=${virtualAccount.userId}, +₦${amount}, tx=${transaction[0]._id}`,
      );
    });

    return res.status(200).json({ status: "success" });
  } catch (error) {
    // Handle known idempotency case
    if (error?.message === "DUPLICATE_TX") {
      return res.status(200).json({ status: "ignored" });
    }

    // Robust error logging
    const errorMessage =
      error?.message || String(error) || "Unknown error occurred";
    logger.error("Webhook processing failed:", {
      message: errorMessage,
    });

    // Always respond to the webhook provider
    return res.status(500).json({ error: "Webhook processing failed" });
  } finally {
    session.endSession();
  }
};

//emailFundingWebhook.js

exports.emailInBound = async (req, res) => {
  const clientIp = requestIp.getClientIp(req);

  // Optional secret check
  const secret = req.query.s;
  if (WEBHOOK_SECRET && secret !== WEBHOOK_SECRET) {
    return res.status(401).send("unauthorized");
  }

  // IP whitelist
  const allowedIPs = await getAllowedIPs();
  if (!clientIp || !allowedIPs.includes(clientIp)) {
    return res.status(401).send("unauthorized IP");
  }

  const { messageId, from, subject = "", text, raw } = req.body;

  // Extract sender email
  let fromEmail = "";
  if (from) {
    if (typeof from === "string") fromEmail = from;
    else if (from.text) fromEmail = from.text;
    else if (from.value?.[0]?.address) fromEmail = from.value[0].address;
  }
  fromEmail = fromEmail.toLowerCase();
  const subjectLow = subject.toLowerCase();

  console.log("Moniepoint Alert →", { fromEmail, subject, messageId });

  // STRICT: Only Moniepoint credit alerts
  if (
    !fromEmail.includes("no-reply@moniepoint.com") ||
    !subjectLow.includes("credit alert")
  ) {
    logger.info("Ignored non-moniepoint email", { fromEmail, subject });
    return res.status(200).send("ignored");
  }

  // Parse email body
  let body = text;
  if (!body && raw) {
    try {
      const parsed = await simpleParser(raw);
      body = parsed.text || "";
    } catch (e) {
      console.error("Email parse failed:", e);
      return res.status(500).send("parse-error");
    }
  }
  if (!body) return res.status(400).send("no-body");

  // Extract Amount
  const amountMatch = body.match(
    /Credit Amount[\s\n:]*₦?\s*([\d,]+(\.\d{2})?)/i,
  );
  const amount = amountMatch
    ? parseFloat(amountMatch[1].replace(/,/g, ""))
    : null;
  if (!amount || amount <= 0) return res.status(200).send("no-amount");

  // Extract Narration & Sender Name
  const narrationMatch = body.match(/Narration:\s*([^\n\r]+)/i);
  const rawNarration = narrationMatch ? narrationMatch[1].trim() : "";

  const senderNameMatch = body.match(/Sender['’]?s Name[\s:]*([^\n\r]+)/i);
  const senderName = senderNameMatch ? senderNameMatch[1].trim() : null;

  const codeMatch = rawNarration.match(/[A-Z0-9]{8}/); // Looks for exactly 8 uppercase alphanum
  if (!codeMatch) {
    logger.info("No funding code found in narration", { rawNarration });
    return res.status(200).send("no-code");
  }

  const code = codeMatch[0];

  // Find user with active funding code
  const user = await User.findOne({
    currentFundingCode: code,
  });

  if (!user) {
    logger.info(`No user found for funding code ${code}`, {
      narration: rawNarration,
    });
  } else {
    logger.info(`Funding matched via code ${code} for user ${user.uid}`);
  }

  // Idempotency: Check if already processed
  const alreadyProcessed = await Transaction.findOne({
    $or: [
      { "metadata.messageId": messageId },
      { reference: rawNarration, amount, type: "deposit" },
    ],
  });

  if (alreadyProcessed) {
    logger.info("Duplicate ignored:", messageId || rawNarration);
    return res.status(200).send("already-processed");
  }

  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      if (user) {
        // Find or create wallet
        let wallet = await Wallet.findOne({ userId: user._id }).session(
          session,
        );
        if (!wallet) {
          wallet = await Wallet.create(
            [
              {
                userId: user._id,
                balance: 0,
                escrowBalance: 0,
                payoutBalance: 0,
              },
            ],
            { session },
          )[0];
        }

        wallet.transactions.push({
          type: "topup",
          amount,
          status: "completed",
          description: `Wallet top-up via Moniepoint (${rawNarration})`,
        });

        // Create transaction record
        // await Transaction.create(
        //   [
        //     {
        //       userId: user._id,
        //       walletId: wallet._id,
        //       type: "deposit",
        //       amount,
        //       reference: rawNarration,
        //       status: "completed",
        //       metadata: { messageId, source: "moniepoint_email", auto: true },
        //     },
        //   ],
        //   { session }
        // )[0];

        // Update wallet
        wallet.balance += amount;
        await applyFundingFraudCheck(user._id, amount, "email");
        wallet.updatedAt = new Date();
        await wallet.save({ session });

        console.log(
          `Wallet funded +₦${amount} for user ${user.uid} (${user._id})`,
        );

        await User.updateOne(
          { _id: user._id },
          {
            $unset: {
              currentFundingCode: "",
              fundingCodeExpires: "",
            },
          },
          { session },
        );
      } else {
        try {
          await PendingFunding.create(
            [
              {
                amount,
                narration: rawNarration,
                senderName,
                messageId,
                rawEmailSnippet: body.substring(0, 500),
              },
            ],
            { session },
          );
        } catch (pendingErr) {
          if (pendingErr.code !== 11000) throw pendingErr; // Only ignore duplicate key
          logger.info("PendingFunding already exists (idempotent)", {
            messageId,
          });
        }
      }
    });

    return res.status(200).send(user ? "funded" : "pending-claim");
  } catch (err) {
    console.error("Transaction failed:", err);
    return res.status(500).send("tx-failed");
  } finally {
    session.endSession();
  }
};
