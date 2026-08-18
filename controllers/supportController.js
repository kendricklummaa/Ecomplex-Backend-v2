// backend/controllers/supportController.js
const mongoose = require("mongoose");
const Support = require("../models/Support");
const Order = require("../models/Order");
const Wallet = require("../models/Wallet");
const User = require("../models/User");
const { sendEmail } = require("../services/emailService");
const sanitizeHtml = require("sanitize-html");
const Store = require("../models/Store");
const { uploadImage } = require("../config/cloudinary");
const { Socket } = require("socket.io");

const fs = require("fs");
const path = require("path");
const os = require("os");

// controllers/supportController.js — createTicket (updated)
// Changes:
//  1. Added "invoice_dispute" type that links to Invoice instead of Order
//  2. Handles base64 attachments from the mini app dispute screen
//  3. All existing "dispute" and "support" flows are 100% unchanged

const createTicket = async (req, res) => {
  const {
    type,
    orderId,
    subject,
    issue,
    files,
    name,
    email,
    // ── NEW: invoice dispute fields ──────────────────────────────────────────
    invoiceId, // invoice being disputed
    reason, // e.g. "not_delivered"
    details, // description from mini app
    attachments, // [{ name, mimeType, size, data }] — base64 from mini app
  } = req.body;

  const {
    _id: userMongoId,
    role,
    email: userEmail,
    firstName,
    lastName,
  } = req.user || {};

  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    let buyerId, vendorId, guestName, guestEmail;

    // =========================================================================
    // === 1A. EXISTING: ORDER-BASED DISPUTE ===================================
    // =========================================================================
    if (type === "dispute") {
      if (!orderId) return res.status(400).json({ msg: "Order ID required" });

      const order = await Order.findOne({ orderId }).session(session);
      if (!order) return res.status(404).json({ msg: "Order not found" });
      if (order.disputeStatus !== "none") {
        return res
          .status(400)
          .json({ msg: "A dispute already exists for this order" });
      }
      if (["completed", "cancelled"].includes(order.status)) {
        return res
          .status(400)
          .json({ msg: "Cannot dispute completed or cancelled orders" });
      }

      const store = await Store.findById(order.storeId).session(session);
      if (!store) return res.status(404).json({ msg: "Store not found" });

      const vendor = await User.findById(store.vendor).session(session);
      if (!vendor) return res.status(404).json({ msg: "Vendor not found" });

      const isParty =
        (role === "buyer" && order.buyerId.equals(userMongoId)) ||
        (role === "vendor" && vendor._id.equals(userMongoId));

      if (!isParty) return res.status(403).json({ msg: "Not authorized" });

      buyerId = order.buyerId;
      vendorId = vendor._id;

      order.disputeStatus = "open";
      await order.save({ session });
    }

    // =========================================================================
    // === 1B. NEW: INVOICE-BASED DISPUTE (from Telegram mini app) ============
    // =========================================================================
    else if (type === "invoice_dispute") {
      if (!invoiceId) {
        return res.status(400).json({ msg: "Invoice ID required" });
      }

      // Load the invoice
      const invoice = await Invoice.findById(invoiceId).session(session);
      if (!invoice) {
        return res.status(404).json({ msg: "Invoice not found" });
      }

      // Only buyer or vendor on this invoice can raise a dispute
      const isVendor = invoice.vendorId?.toString() === userMongoId?.toString();
      const isBuyer = invoice.buyerId?.toString() === userMongoId?.toString();

      if (!isVendor && !isBuyer) {
        return res
          .status(403)
          .json({ msg: "Not authorized to dispute this invoice" });
      }

      // Invoice must be in "paid" state to dispute
      if (invoice.status !== "paid") {
        return res.status(400).json({
          msg:
            invoice.status === "created"
              ? "Cannot dispute an unpaid invoice"
              : invoice.status === "released"
                ? "Cannot dispute a completed transaction"
                : "This invoice cannot be disputed",
        });
      }

      // Prevent duplicate disputes — check if a ticket already exists for this invoice
      const existingDispute = await Support.findOne({
        invoiceId,
        type: "invoice_dispute",
        status: { $nin: ["Closed", "Resolved"] },
      }).session(session);

      if (existingDispute) {
        return res.status(400).json({
          msg: "A dispute already exists for this invoice",
          ticketId: existingDispute.ticketId,
        });
      }

      buyerId = invoice.buyerId;
      vendorId = invoice.vendorId;

      // Validate attachments (server-side — never trust the client)
      const incomingAttachments = Array.isArray(attachments) ? attachments : [];

      if (incomingAttachments.length > 5) {
        return res.status(400).json({ msg: "Maximum 5 attachments allowed" });
      }

      const ALLOWED_MIME_TYPES = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf",
      ];
      const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
      const MAX_BASE64_LENGTH = Math.ceil(MAX_SIZE_BYTES * 1.37); // base64 overhead

      for (const att of incomingAttachments) {
        if (!ALLOWED_MIME_TYPES.includes(att.mimeType)) {
          return res
            .status(400)
            .json({ msg: `Invalid file type: ${att.name}` });
        }
        if (att.size > MAX_SIZE_BYTES) {
          return res
            .status(400)
            .json({ msg: `File too large (max 5MB): ${att.name}` });
        }
        if (att.data && att.data.length > MAX_BASE64_LENGTH) {
          return res
            .status(400)
            .json({ msg: `File data corrupted: ${att.name}` });
        }
      }

      // Build structured attachment objects for storage
      // Store base64 data — admin panel can serve these as data URIs
      const sanitizedAttachments = incomingAttachments.map((att) => ({
        name: att.name,
        mimeType: att.mimeType,
        size: att.size,
        data: att.data || null, // base64 string
        uploadedAt: new Date(),
      }));

      // Build ticket subject and issue from mini app fields
      const ticketSubject = `Invoice Dispute — ${reason || "Other"} (${invoiceId})`;
      const ticketIssue =
        details || `Invoice dispute raised by ${isBuyer ? "buyer" : "seller"}`;

      const sanitizedIssue = sanitizeHtml(ticketIssue, {
        allowedTags: [],
        allowedAttributes: {},
      });
      const sanitizedSubject = sanitizeHtml(ticketSubject, {
        allowedTags: [],
        allowedAttributes: {},
      });
      const sanitizedReason = sanitizeHtml(reason || "other", {
        allowedTags: [],
        allowedAttributes: {},
      });

      // Create the ticket
      const ticket = new Support({
        type: "invoice_dispute",
        invoiceId, // link to Invoice
        orderId: null, // no Order ID for invoice disputes
        buyerId,
        vendorId,
        subject: sanitizedSubject,
        issue: sanitizedIssue,
        reason: sanitizedReason,
        attachments: sanitizedAttachments,
        files: [], // legacy field — keep empty for invoice disputes
        messages: [
          {
            sender: isBuyer ? "buyer" : "vendor",
            text: sanitizedIssue,
            files: [],
          },
        ],
        status: "Open",
      });

      await ticket.save({ session });

      // ── Notify both parties via email ──────────────────────────────────────
      const buyer = await User.findById(buyerId)
        .select("email firstName lastName")
        .session(session);
      const vendor = await User.findById(vendorId)
        .select("email firstName lastName")
        .session(session);

      const initiatorName =
        `${firstName || ""} ${lastName || ""}`.trim() || "User";
      const attachmentNote =
        sanitizedAttachments.length > 0
          ? ` (${sanitizedAttachments.length} file${sanitizedAttachments.length !== 1 ? "s" : ""} attached)`
          : "";

      // Notify admin
      const admin = await User.findOne({ role: "super-admin" })
        .select("email")
        .session(session);
      if (admin?.email) {
        await sendEmail({
          to: admin.email,
          type: "ticket_created",
          data: {
            ticketId: ticket.ticketId,
            type: "invoice_dispute",
            subject: sanitizedSubject,
          },
        });
        await new Promise((resolve) => setTimeout(resolve, 500));
      }

      // Notify buyer
      if (buyer?.email) {
        await sendEmail({
          to: buyer.email,
          type: "dispute_created",
          data: {
            ticketId: ticket.ticketId,
            subject: sanitizedSubject + attachmentNote,
            initiatorName,
            role: "buyer",
          },
        });
        await new Promise((resolve) => setTimeout(resolve, 500));
      }

      // Notify vendor
      if (vendor?.email) {
        await sendEmail({
          to: vendor.email,
          type: "vendor_dispute_created",
          data: {
            ticketId: ticket.ticketId,
            subject: sanitizedSubject + attachmentNote,
            initiatorName,
            role: "vendor",
          },
        });
      }

      await session.commitTransaction();
      return res.status(201).json({ ticketId: ticket.ticketId });
    }

    // =========================================================================
    // === 1C. EXISTING: GENERAL SUPPORT TICKET ================================
    // =========================================================================
    else {
      if (userMongoId) {
        buyerId = role === "buyer" ? userMongoId : null;
        vendorId = role === "vendor" ? userMongoId : null;
      } else {
        if (!email || !name)
          return res.status(400).json({ msg: "Name and email required" });
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email))
          return res.status(400).json({ msg: "Invalid email" });
        guestName = name;
        guestEmail = email;
      }
    }

    // =========================================================================
    // === 2–6. EXISTING: SHARED FLOW (support + order dispute) ================
    // Unchanged — only runs for type === "dispute" or type === "support"
    // =========================================================================

    const sanitizedIssue = sanitizeHtml(issue, {
      allowedTags: [],
      allowedAttributes: {},
    });
    const sanitizedSubject = sanitizeHtml(subject, {
      allowedTags: [],
      allowedAttributes: {},
    });

    const ticket = new Support({
      type,
      orderId: type === "dispute" ? orderId : null,
      buyerId,
      vendorId,
      guestName,
      guestEmail,
      subject: sanitizedSubject,
      issue: sanitizedIssue,
      files: files || [],
      messages: [
        {
          sender: userMongoId ? role : "guest",
          text: sanitizedIssue,
          files: files || [],
        },
      ],
      status: "Open",
    });

    await ticket.save({ session });

    await Order.findOneAndUpdate(
      { orderId },
      { dispute: ticket._id, disputeStatus: "open" },
      { session },
    );

    // === 5. EMAIL NOTIFICATIONS (existing logic — unchanged) ===
    let userEmailToNotify = null;
    let userName = "Valued Customer";

    if (userMongoId) {
      userEmailToNotify = userEmail;
      userName = `${firstName} ${lastName}`;
    } else if (guestEmail) {
      userEmailToNotify = guestEmail;
      userName = guestName;
    }

    if (type === "support" && userEmailToNotify) {
      await sendEmail({
        to: userEmailToNotify,
        type: "support_confirmation",
        data: { ticketId: ticket.ticketId, name: userName },
      });
    }

    const admin = await User.findOne({ role: "super-admin" }).select("email");
    if (admin?.email) {
      await sendEmail({
        to: admin.email,
        type: "ticket_created",
        data: { ticketId: ticket.ticketId, type, subject: sanitizedSubject },
      });
    }

    if (type === "dispute") {
      const buyer = await User.findById(buyerId).select(
        "email firstName lastName",
      );
      const vendor = await User.findById(vendorId).select(
        "email firstName lastName storeName",
      );

      const initiatorName = userMongoId
        ? `${firstName} ${lastName}`
        : guestName;
      const storeName = vendor?.storeName || "Vendor Store";

      if (buyer?.email) {
        await sendEmail({
          to: buyer.email,
          type: "dispute_created",
          data: {
            ticketId: ticket.ticketId,
            orderId,
            subject: sanitizedSubject,
            initiatorName,
            storeName,
            role: "buyer",
          },
        });
        await new Promise((resolve) => setTimeout(resolve, 700));
      }

      if (vendor?.email) {
        await sendEmail({
          to: vendor.email,
          type: "vendor_dispute_created",
          data: {
            ticketId: ticket.ticketId,
            orderId,
            subject: sanitizedSubject,
            initiatorName,
            storeName,
            role: "vendor",
          },
        });
      }
    }

    await session.commitTransaction();
    res.status(201).json({ ticketId: ticket.ticketId });
  } catch (err) {
    await session.abortTransaction();
    console.error("Create ticket error:", err);
    res.status(500).json({ msg: err.message });
  } finally {
    session.endSession();
  }
};

const getMyTickets = async (req, res) => {
  try {
    const user = req.user;
    if (!user) return res.status(401).json({ msg: "No user session" });

    const { _id: userMongoId, role, email: userEmail } = user;

    let query = {};

    if (role === "super-admin") {
      query = {};
    } else if (role === "vendor") {
      // Find all tickets where vendorId matches
      query = { vendorId: userMongoId };
    } else {
      query = {
        $or: [{ buyerId: userMongoId }, { guestEmail: userEmail }],
      };
    }

    const tickets = await Support.find(query)
      .populate("buyerId", "firstName lastName email")
      .populate("vendorId", "firstName lastName email storeName")
      .sort({ createdAt: -1 });

    res.json(tickets);
  } catch (err) {
    console.error("getMyTickets error:", err);
    res.status(500).json({ msg: err.message });
  }
};

const getTicketById = async (req, res) => {
  try {
    const { ticketId } = req.params;
    const user = req.user;
    if (!user) return res.status(401).json({ msg: "No user session" });

    const { _id: userMongoId, role, email: userEmail } = user;

    const ticket = await Support.findOne({ ticketId }).populate(
      "buyerId vendorId resolvedBy",
      "firstName lastName email storeName",
    );

    if (!ticket) return res.status(404).json({ msg: "Not found" });

    const isParticipant =
      role === "super-admin" ||
      (ticket.buyerId && ticket.buyerId._id.equals(userMongoId)) ||
      (ticket.vendorId && ticket.vendorId._id.equals(userMongoId)) ||
      ticket.guestEmail === userEmail;

    if (!isParticipant) return res.status(403).json({ msg: "Unauthorized" });

    res.json(ticket);
  } catch (err) {
    console.error("getTicketById error:", err);
    res.status(500).json({ msg: err.message });
  }
};

const sendMessage = async (req, res) => {
  const { ticketId } = req.params;
  const { text } = req.body;
  const { _id: userMongoId, role, email: userEmail } = req.user;

  try {
    const ticket = await Support.findOne({ ticketId }).populate(
      "buyerId vendorId",
      "email firstName lastName",
    );

    if (!ticket) return res.status(404).json({ msg: "Ticket not found" });

    const isParticipant =
      role === "super-admin" ||
      (ticket.buyerId && ticket.buyerId._id.equals(userMongoId)) ||
      (ticket.vendorId && ticket.vendorId._id.equals(userMongoId)) ||
      ticket.guestEmail === userEmail;

    if (!isParticipant) return res.status(403).json({ msg: "Unauthorized" });

    // === UPLOAD FILES ===
    let fileUrls = [];
    if (req.files && req.files.length > 0) {
      const tempDir = os.tmpdir();

      fileUrls = await Promise.all(
        req.files.map(async (file) => {
          const tempFilePath = path.join(
            tempDir,
            `dispute-${Date.now()}-${Math.random().toString(36).substring(2, 8)}${path.extname(file.originalname)}`,
          );

          await fs.promises.writeFile(tempFilePath, file.buffer);

          try {
            return await uploadImage(tempFilePath, "ecom/disputes");
          } finally {
            await fs.promises.unlink(tempFilePath).catch(() => {});
          }
        }),
      );
    }

    // === PUSH MESSAGE ===
    const message = {
      sender: role,
      text: text?.trim() || "",
      files: fileUrls,
      sentAt: new Date(),
      status: "sent",
      seenBy: [userMongoId],
    };

    ticket.messages.push(message);
    await ticket.save();

    const savedMsg = ticket.messages[ticket.messages.length - 1].toObject();
    savedMsg._id = savedMsg._id.toString();

    // === SOCKET.IO ===
    const io = req.app.get("io");
    if (io) {
      io.to(ticketId).emit("new_message", savedMsg);
    }

    // === SEND EMAILS (fire and forget) ===
    const admin = await User.findOne({ role: "super-admin" });
    const recipients = [
      ticket.buyerId && {
        email: ticket.buyerId.email,
        name: `${ticket.buyerId.firstName} ${ticket.buyerId.lastName}`,
        role: "buyer",
      },
      ticket.vendorId && {
        email: ticket.vendorId.email,
        name: `${ticket.vendorId.firstName} ${ticket.vendorId.lastName}`,
        role: "vendor",
      },
      admin && { email: admin.email, name: "Admin", role: "super-admin" },
      ticket.guestEmail && {
        email: ticket.guestEmail,
        name: "Guest",
        role: "guest",
      },
    ].filter((r) => r && r.role !== role);

    // Fire and forget — don't await, don't crash
    recipients.forEach(async (r) => {
      try {
        await sendEmail({
          to: r.email,
          type: "ticket_message",
          data: {
            ticketId,
            sender: role.toUpperCase(),
            text: message.text,
            name: r.name,
            replyUrl: `https://khalifacomplex.com/disputes/${ticketId}`,
            hasFiles: fileUrls.length > 0,
          },
        });
      } catch (emailErr) {
        console.error(`Failed to send email to ${r.email}:`, emailErr);
        // Don't break the API
      }
    });

    // === ONLY ONE RESPONSE ===
    res.json(savedMsg);
  } catch (err) {
    console.error("sendMessage error:", err);
    // Only respond if not already sent
    if (!res.headersSent) {
      res.status(500).json({ msg: "Server error" });
    }
  }
};

// // RESOLVE DISPUTE
// const resolveDispute = async (req, res) => {
//   const { resolution, refundAmount } = req.body;
//   const session = await mongoose.startSession();
//   session.startTransaction();

//   try {
//     const ticket = await Support.findOne({ ticketId: req.params.ticketId }).session(session);
//     if (!ticket || ticket.type !== 'dispute') return res.status(400).json({ msg: 'Invalid dispute ticket' });

//     const order = await Order.findOne({ orderId: ticket.orderId }).session(session);
//     if (!order) return res.status(404).json({ msg: 'Order not found' });

//     // === 1. UPDATE TICKET ===
//     ticket.status = 'Resolved';
//     ticket.resolution = resolution;
//     ticket.refundAmount = refundAmount || 0;
//     ticket.resolvedBy = req.user._id;
//     ticket.resolvedAt = new Date();
//     await ticket.save({ session });

//     // === 2. HANDLE REFUND (ONLY VENDOR ESCROW) ===
//     if ((resolution === 'refund' || resolution === 'partial') && refundAmount > 0) {
//       const buyerWallet = await Wallet.findOne({ userId: ticket.buyerId }).session(session);
//       const vendorWallet = await Wallet.findOne({ userId: ticket.vendorId }).session(session);

//       if (!buyerWallet || !vendorWallet) {
//         throw new Error('Wallet not found');
//       }

//       const vendorShare = order.total - order.adminFee;
//       const maxRefund = Math.min(refundAmount, vendorShare);

//       if (vendorWallet.escrowBalance < maxRefund) {
//         throw new Error(`Insufficient escrow balance. Available: ₦${vendorWallet.escrowBalance}`);
//       }

//       // === DEDUCT FROM VENDOR ESCROW ===
//       vendorWallet.escrowBalance -= maxRefund;
//       vendorWallet.transactions.push({
//         type: 'escrow_debit',
//         amount: -maxRefund,
//         orderId: order._id,
//         ticketId: ticket.ticketId,
//         status: 'completed',
//         description: `Dispute refund (TKT: ${ticket.ticketId})`
//       });

//       // === CREDIT BUYER (ONLY VENDOR SHARE) ===
//       buyerWallet.balance += maxRefund;
//       buyerWallet.transactions.push({
//         type: 'refund',
//         amount: maxRefund,
//         orderId: order._id,
//         ticketId: ticket.ticketId,
//         status: 'completed',
//         description: `Refunded ₦${maxRefund} (platform fee ₦${order.adminFee} not refunded)`
//       });

//       await buyerWallet.save({ session });
//       await vendorWallet.save({ session });
//     }

//     // Release the full escrow hold for the buyer (regardless of refund amount)
//     const buyerWallet = await Wallet.findOne({ userId: ticket.buyerId }).session(session);
//     if (!buyerWallet) {
//       throw new Error('Buyer wallet not found during escrow release');
//     }

//     buyerWallet.buyerEscrowBalance -= order.total;

//     // Optional safety: prevent negative
//     if (buyerWallet.buyerEscrowBalance < 0) {
//       buyerWallet.buyerEscrowBalance = 0;
//     }

//     // === 3. UPDATE ORDER ===
//     // order.disputeStatus = 'resolved';
//     // await order.save({ session });
//      // === AUTO-COMPLETE ORDER ON RESOLUTION ===
//     // === AUTO-COMPLETE ORDER ON RESOLUTION ===
//     if (ticket.orderId && order && order.status !== 'completed') {
//       order.status = 'completed';
//       order.disputeStatus = 'resolved';
//       await order.save({ session });
//     }

//     // === 4. SEND EMAILS ===
//     const buyer = await User.findById(ticket.buyerId).session(session);
//     const vendor = await User.findById(ticket.vendorId).session(session);

//     const refundText = refundAmount > 0
//       ? `₦${refundAmount.toLocaleString()} has been refunded to your wallet. Note: Platform fee of ₦${order.adminFee.toLocaleString()} is non-refundable.`
//       : 'No refund issued.';

//     await sendEmail({
//       to: buyer.email,
//       type: 'dispute_resolved',
//       data: {
//         ticketId: ticket.ticketId,
//         resolution,
//         refundAmount,
//         message: refundText
//       }
//     });

//     await sendEmail({
//       to: vendor.email,
//       type: 'dispute_resolved',
//       data: {
//         ticketId: ticket.ticketId,
//         resolution,
//         refundAmount,
//         message: refundAmount > 0
//           ? `₦${refundAmount.toLocaleString()} was deducted from your escrow.`
//           : 'No deduction from escrow.'
//       }
//     });

//     await session.commitTransaction();
//     res.json({ msg: 'Dispute resolved successfully', refundAmount });
//   } catch (err) {
//     await session.abortTransaction();
//     console.error('Resolve dispute error:', err);
//     res.status(500).json({ msg: err.message });
//   } finally {
//     session.endSession();
//   }
// };

// RESOLVE DISPUTE
const resolveDispute = async (req, res) => {
  const { resolution, refundAmount } = req.body;
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const ticket = await Support.findOne({
      ticketId: req.params.ticketId,
    }).session(session);
    if (!ticket || ticket.type !== "dispute")
      return res.status(400).json({ msg: "Invalid dispute ticket" });

    const order = await Order.findOne({ orderId: ticket.orderId }).session(
      session,
    );
    if (!order) return res.status(404).json({ msg: "Order not found" });

    // === 1. UPDATE TICKET ===
    ticket.status = "Resolved";
    ticket.resolution = resolution;
    ticket.refundAmount = refundAmount || 0;
    ticket.resolvedBy = req.user._id;
    ticket.resolvedAt = new Date();
    await ticket.save({ session });

    let buyerWallet; // Declare once so we can reuse

    // === 2. HANDLE REFUND (ONLY VENDOR ESCROW) ===
    if (
      (resolution === "refund" || resolution === "partial") &&
      refundAmount > 0
    ) {
      buyerWallet = await Wallet.findOne({ userId: ticket.buyerId }).session(
        session,
      );
      const vendorWallet = await Wallet.findOne({
        userId: ticket.vendorId,
      }).session(session);

      if (!buyerWallet || !vendorWallet) {
        throw new Error("Wallet not found");
      }

      const vendorShare = order.total - order.adminFee;
      const maxRefund = Math.min(refundAmount, vendorShare);

      if (vendorWallet.escrowBalance < maxRefund) {
        throw new Error(
          `Insufficient escrow balance. Available: ₦${vendorWallet.escrowBalance}`,
        );
      }

      // === DEDUCT FROM VENDOR ESCROW ===
      vendorWallet.escrowBalance -= maxRefund;
      vendorWallet.transactions.push({
        type: "escrow_debit",
        amount: -maxRefund,
        orderId: order._id,
        ticketId: ticket.ticketId,
        status: "completed",
        description: `Dispute refund (TKT: ${ticket.ticketId})`,
      });

      // === CREDIT BUYER (ONLY VENDOR SHARE) ===
      buyerWallet.balance += maxRefund;
      buyerWallet.transactions.push({
        type: "refund",
        amount: maxRefund,
        orderId: order._id,
        ticketId: ticket.ticketId,
        status: "completed",
        description: `Refunded ₦${maxRefund} (platform fee ₦${order.adminFee} not refunded)`,
      });

      await vendorWallet.save({ session });
      // Do NOT save buyerWallet yet — we'll save it once after escrow release
    }

    // === RELEASE BUYER ESCROW HOLD (ALWAYS, regardless of refund) ===
    if (!buyerWallet) {
      buyerWallet = await Wallet.findOne({ userId: ticket.buyerId }).session(
        session,
      );
    }

    if (!buyerWallet) {
      throw new Error("Buyer wallet not found during escrow release");
    }

    buyerWallet.buyerEscrowBalance -= order.total;

    // Safety guard (should rarely trigger)
    if (buyerWallet.buyerEscrowBalance < 0) {
      console.warn(
        `Negative escrow prevented for buyer ${ticket.buyerId}: was ${buyerWallet.buyerEscrowBalance}`,
      );
      buyerWallet.buyerEscrowBalance = 0;
    }

    await buyerWallet.save({ session });

    // === 3. UPDATE ORDER ===
    if (ticket.orderId && order && order.status !== "completed") {
      order.status = "completed";
      order.disputeStatus = "resolved";
      await order.save({ session });
    }

    // === 4. SEND EMAILS ===
    const buyer = await User.findById(ticket.buyerId).session(session);
    const vendor = await User.findById(ticket.vendorId).session(session);

    const refundText =
      refundAmount > 0
        ? `₦${refundAmount.toLocaleString()} has been refunded to your wallet. Note: Platform fee of ₦${order.adminFee.toLocaleString()} is non-refundable.`
        : "No refund issued.";

    await sendEmail({
      to: buyer.email,
      type: "dispute_resolved",
      data: {
        ticketId: ticket.ticketId,
        resolution,
        refundAmount,
        message: refundText,
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 700));

    await sendEmail({
      to: vendor.email,
      type: "dispute_resolved",
      data: {
        ticketId: ticket.ticketId,
        resolution,
        refundAmount,
        message:
          refundAmount > 0
            ? `₦${refundAmount.toLocaleString()} was deducted from your escrow.`
            : "No deduction from escrow.",
      },
    });

    await session.commitTransaction();
    res.json({ msg: "Dispute resolved successfully", refundAmount });
  } catch (err) {
    await session.abortTransaction();
    console.error("Resolve dispute error:", err);
    res.status(500).json({ msg: err.message });
  } finally {
    session.endSession();
  }
};

// UPDATE SUPPORT
const updateSupportTicketStatus = async (req, res) => {
  const { ticketId } = req.params;
  const { status, adminNote } = req.body;

  try {
    const ticket = await Support.findOne({ ticketId }).populate(
      "buyerId vendorId",
      "firstName lastName email",
    );

    if (!ticket) return res.status(404).json({ msg: "Not found" });
    if (req.user.role !== "super-admin")
      return res.status(403).json({ msg: "Unauthorized" });

    ticket.status = status;
    ticket.adminNote = adminNote;
    ticket.resolvedAt = new Date();
    await ticket.save();

    // === GET USER EMAIL + NAME ===
    let userEmail = ticket.guestEmail;
    let userName = ticket.guestName || "Valued Customer";

    if (ticket.buyerId) {
      userEmail = ticket.buyerId.email;
      userName = `${ticket.buyerId.firstName} ${ticket.buyerId.lastName}`;
    }

    if (!userEmail) {
      console.warn(`No email for ticket ${ticketId}`);
      return res.json({ msg: "Updated (no email)" });
    }

    // === SEND EMAIL ===
    await sendEmail({
      to: userEmail,
      type: "support_resolved",
      data: {
        ticketId,
        adminNote,
        name: userName,
      },
    });

    res.json({ msg: "Updated & email sent" });
  } catch (err) {
    console.error("Email error:", err);
    res.status(500).json({ msg: err.message });
  }
};

module.exports = {
  createTicket,
  getMyTickets,
  getTicketById,
  sendMessage,
  resolveDispute,
  updateSupportTicketStatus,
};
