// controllers/invoiceController.js
const mongoose = require("mongoose");
const Invoice = require("../models/Invoice");
const User = require("../models/User");
const Store = require("../models/Store");
const FactoryStore = require("../models/FactoryStore");
const { sendEmail } = require("../services/emailService");
const { notifyInvoiceCreated } = require("../utils/telegram");

// Simple currency formatter for NGN
const formatCurrency = (amount, currency = "NGN") => {
  if (amount == null || isNaN(amount)) return "₦0.00";

  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

// const createInvoice = async (req, res) => {
//   const {
//     storeId,
//     itemName,
//     quantity,
//     itemCost,
//     deliveryCost,
//     total,
//     estDelivery,
//     selectedDeliveryState,
//     note,
//     buyerPhone,
//     buyerEmail,
//     productId,
//     productModel,
//   } = req.body;

//   try {
//     // Validate required fields
//     if (
//       !itemName?.trim() ||
//       !quantity || quantity < 1 ||
//       !itemCost || itemCost <= 0 ||
//       !deliveryCost || deliveryCost < 0 ||
//       !total ||
//       (!buyerPhone && !buyerEmail)
//     ) {
//       return res.status(400).json({ message: 'Missing or invalid required fields' });
//     }

//    let store = null;
//     let storeType = null;

//     // // Authorization: vendor owns the store
//     // store = await Store.findOne({ _id: storeId, vendor: req.user._id });
//     // if (store) {
//     //   storeType = 'normal';
//     // } else {
//     //   // Then try FactoryStore
//     //   store = await FactoryStore.findOne({ _id: storeId, owner: req.user._id });
//     //   if (store) {
//     //     storeType = 'factory';
//     //   }
//     // }
//     // if (!store) return res.status(403).json({ message: 'Unauthorized - store not found or not yours' });

//      // Only validate store if provided
//     if (storeId) {
//       store = await Store.findOne({ _id: storeId, vendor: req.user._id });
//       if (store) {
//         storeType = 'normal';
//       } else {
//         store = await FactoryStore.findOne({ _id: storeId, owner: req.user._id });
//         if (store) storeType = 'factory';
//       }
//       if (!store) {
//         return res.status(403).json({ message: 'Store not found or not owned by you' });
//       }
//     }

//      let validatedProductId = null;
//     let validatedProductModel = null;

// if (productId) {
//   if (!productModel || !['Product', 'FactoryProduct'].includes(productModel)) {
//     return res.status(400).json({
//       message: 'If productId is provided, productModel must be "Product" or "FactoryProduct"'
//     });
//   }

//   const ProductModel = productModel === 'FactoryProduct'
//     ? require('../models/FactoryProduct')
//     : require('../models/Product');

//   const product = await ProductModel.findById(productId);
//   if (!product) {
//     return res.status(404).json({ message: 'Linked product not found' });
//   }

//  validatedProductId = productId;
//   validatedProductModel = productModel;

// }

// // ────────────────────────────────────────────────
//     // Upgrade to vendor if not already
//     // ────────────────────────────────────────────────
//     let roleUpgraded = false;
//     if (req.user.role !== 'vendor') {
//       await User.findByIdAndUpdate(req.user._id, {
//         $set: { role: 'vendor' }
//       });
//       roleUpgraded = true;
//     }

//     // Find buyer (phone OR email)
//     const buyerQuery = {};
//     if (buyerPhone) buyerQuery.phoneNumber = buyerPhone.trim();
//     if (buyerEmail) buyerQuery.email = buyerEmail.trim().toLowerCase();

//     const buyer = await User.findOne(buyerQuery);
//     if (!buyer) {
//       return res.status(404).json({
//         message: 'No registered buyer found with this phone or email'
//       });
//     }

//     // Prevent self-invoicing (optional but good UX)
//     if (buyer._id.toString() === req.user._id.toString()) {
//       return res.status(400).json({ message: 'Cannot create invoice for yourself' });
//     }

//     const invoice = new Invoice({
//       vendorId: req.user._id,
//       buyerId: buyer._id,
//       storeId: storeId || null,
//      storeType: storeType || null,
//      productId: validatedProductId || null,
//      productModel: validatedProductModel || null,
//       itemName: itemName.trim(),
//       quantity: parseInt(quantity),
//       itemCost: parseFloat(itemCost),
//       deliveryCost: parseFloat(deliveryCost),
//       total: parseFloat(total),
//       estDelivery: estDelivery || null,
//       selectedDeliveryState: selectedDeliveryState || null,
//       note: note?.trim() || null,
//       expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
//     });

//     await invoice.save();

//      // NEW: Upgrade buyer → vendor if not already
//     // let roleUpgraded = false;
//     // if (req.user.role === 'buyer') {
//     //   await User.findByIdAndUpdate(req.user._id, {
//     //     $set: { role: 'vendor' }
//     //   });
//     //   roleUpgraded = true;
//     // }

//     // Send email to buyer
//     const checkoutLink = `${process.env.FRONTEND_URL}/checkout/invoice/${invoice._id}/pay`;

//     // Decide display name for sender
//   const senderDisplayName = store?.name
//   ? store.name
//   : `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || req.user.email.split('@')[0] || 'Seller';

//     await sendEmail({
//       to: buyer.email,
//       type: "invoiceReceived",
//       data: {
//         buyerName: `${buyer.firstName || ''} ${buyer.lastName || ''}`.trim() || 'Customer',
//         storeName: senderDisplayName,
//         itemName: invoice.itemName,
//         quantity: invoice.quantity,
//         itemCost: formatCurrency(invoice.itemCost, 'NGN'),
//         deliveryCost: formatCurrency(invoice.deliveryCost, 'NGN'),
//         total: formatCurrency(invoice.total, 'NGN'),
//         estDelivery: invoice.estDelivery || 'TBD',
//         selectedDeliveryState: invoice.selectedDeliveryState || 'N/A',
//         note: invoice.note || 'None',
//         checkoutLink,
//         expiresAt: invoice.expiresAt.toLocaleString('en-GB', {
//           dateStyle: 'medium', timeStyle: 'short'
//         }),
//       },
//     });

//     res.status(201).json({
//       message: 'Invoice created and sent to buyer via email',
//       invoiceId: invoice._id,
//       roleUpgraded,
//       newRole: roleUpgraded ? 'vendor' : req.user.role
//     });
//   } catch (err) {
//     console.error('Create invoice error:', err);
//     res.status(500).json({ message: 'Error creating invoice', error: err.message });
//   }
// };

const createInvoice = async (req, res) => {
  const {
    storeId,
    itemName,
    quantity,
    itemCost,
    deliveryCost,
    total,
    estDelivery,
    selectedDeliveryState,
    note,
    buyerPhone,
    buyerEmail,
    productId,
    productModel,
    chatId, // ← from chat modal
  } = req.body;

  try {
    if (
      !itemName?.trim() ||
      !quantity ||
      quantity < 1 ||
      !itemCost ||
      itemCost <= 0 ||
      deliveryCost === undefined ||
      deliveryCost === null ||
      deliveryCost < 0 ||
      !total
    ) {
      return res
        .status(400)
        .json({ message: "Missing or invalid required fields" });
    }

    // When created from chat, buyer contact is not required (buyer is already known from chat)
    if (!chatId && !buyerPhone && !buyerEmail) {
      return res
        .status(400)
        .json({ message: "Buyer phone or email is required" });
    }

    let store = null;
    let storeType = null;

    if (storeId) {
      store = await Store.findOne({ _id: storeId, vendor: req.user._id });
      if (store) {
        storeType = "normal";
      } else {
        store = await FactoryStore.findOne({
          _id: storeId,
          owner: req.user._id,
        });
        if (store) storeType = "factory";
      }
      if (!store) {
        return res
          .status(403)
          .json({ message: "Store not found or not owned by you" });
      }
    }

    let validatedProductId = null;
    let validatedProductModel = null;

    if (productId) {
      if (
        !productModel ||
        !["Product", "FactoryProduct"].includes(productModel)
      ) {
        return res.status(400).json({
          message:
            'If productId is provided, productModel must be "Product" or "FactoryProduct"',
        });
      }

      const ProductModel =
        productModel === "FactoryProduct"
          ? require("../models/FactoryProduct")
          : require("../models/Product");

      const product = await ProductModel.findById(productId);
      if (!product) {
        return res.status(404).json({ message: "Linked product not found" });
      }

      validatedProductId = productId;
      validatedProductModel = productModel;
    }

    // ── Upgrade to vendor if needed ──
    let roleUpgraded = false;
    if (req.user.role !== "vendor" && req.user.role !== "super-admin") {
      await User.findByIdAndUpdate(req.user._id, { $set: { role: "vendor" } });
      roleUpgraded = true;
    }

    // ── Find buyer ──
    let buyer = null;

    if (chatId) {
      // Created from chat — find buyer from chat participants
      const Chat = require("../models/Chat");
      const chat = await Chat.findById(chatId);
      if (!chat) return res.status(404).json({ message: "Chat not found" });

      // The buyer is the other participant (not the current vendor)
      const buyerParticipant = chat.participants.find(
        (p) => p.userId.toString() !== req.user._id.toString(),
      );
      if (!buyerParticipant)
        return res
          .status(400)
          .json({ message: "Could not identify buyer from chat" });

      buyer = await User.findById(buyerParticipant.userId);
    } else {
      // Normal invoice — look up by phone or email
      const buyerQuery = {};
      if (buyerPhone) buyerQuery.phoneNumber = buyerPhone.trim();
      if (buyerEmail) buyerQuery.email = buyerEmail.trim().toLowerCase();
      buyer = await User.findOne(buyerQuery);
    }

    if (!buyer) {
      return res.status(404).json({ message: "No registered buyer found" });
    }

    if (buyer._id.toString() === req.user._id.toString()) {
      return res
        .status(400)
        .json({ message: "Cannot create invoice for yourself" });
    }

    // ── Create invoice ──
    const invoice = new Invoice({
      vendorId: req.user._id,
      buyerId: buyer._id,
      storeId: storeId || null,
      storeType: storeType || null,
      productId: validatedProductId || null,
      productModel: validatedProductModel || null,
      itemName: itemName.trim(),
      quantity: parseInt(quantity),
      itemCost: parseFloat(itemCost),
      deliveryCost: parseFloat(deliveryCost),
      total: parseFloat(total),
      estDelivery: estDelivery || null,
      selectedDeliveryState: selectedDeliveryState || null,
      note: note?.trim() || null,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      chatId: chatId ? chatId : null,
    });

    await invoice.save();

    if (buyer.telegram_id) {
      const senderDisplayName = store?.name
        ? store.name
        : `${req.user.firstName || ""} ${req.user.lastName || ""}`.trim() ||
          "Seller";

      try {
        await notifyInvoiceCreated(
          buyer.telegram_id,
          invoice._id,
          senderDisplayName,
          invoice.itemName,
          invoice.total,
        );
      } catch (telegramErr) {
        console.error("Failed to send Telegram notification:", telegramErr);
        // Don't fail the invoice creation if notification fails
      }
    }

    // ── Send system message to chat (if created from chat) ──
    if (chatId) {
      try {
        const Chat = require("../models/Chat");
        // const chat = await Chat.findById(chatId);
        const chat = await Chat.findById(invoice.chatId);

        if (chat) {
          const vendorName =
            `${req.user.firstName || ""} ${req.user.lastName || ""}`.trim() ||
            "Seller";
          const buyerName =
            `${buyer.firstName || ""} ${buyer.lastName || ""}`.trim() ||
            "Buyer";
          const storeName = store?.name || vendorName;

          const systemText =
            `🧾 Invoice from ${storeName} to ${buyerName}\n\n` +
            `• Item: ${itemName.trim()} (x${quantity})\n` +
            `• Item Cost: ₦${parseFloat(itemCost).toLocaleString()}\n` +
            `• Delivery: ₦${parseFloat(deliveryCost).toLocaleString()}\n` +
            `• Total: ₦${parseFloat(total).toLocaleString()}` +
            (note ? `\n• Note: ${note.trim()}` : "");

          const systemMsg = {
            senderId: null,
            text: systemText,
            isSystem: true,
            systemType: "invoice_created",
            relatedInvoiceId: invoice._id,
            createdAt: new Date(),
          };

          chat.messages.push(systemMsg);
          chat.lastMessage = {
            text: `Invoice created — ₦${parseFloat(total).toLocaleString()}`,
            senderId: null,
            sentAt: new Date(),
          };

          await chat.save();

          // Emit via socket so both parties see it instantly
          const io = req.app.get("io");
          if (io) {
            const savedMsg = chat.messages[chat.messages.length - 1];
            const chatRoom =
              io.sockets.adapter.rooms.get(`chat_${chatId}`) || new Set();

            // Emit to chat room (users currently viewing the chat)
            io.to(`chat_${chatId}`).emit("new_system_message", {
              chatId,
              message: savedMsg,
            });
            io.to(`chat_${chatId}`).emit("invoice_created_notify", {
              chatId,
              invoiceId: invoice._id,
              storeName,
              total: parseFloat(total),
            });

            // Emit to personal rooms ONLY for participants NOT already in the chat room
            chat.participantIds.forEach((pid) => {
              const userRoom = io.sockets.adapter.rooms.get(
                `user_${pid.toString()}`,
              );
              if (!userRoom) return;
              const alreadyInChat = [...userRoom].some((socketId) =>
                chatRoom.has(socketId),
              );
              if (!alreadyInChat) {
                io.to(`user_${pid.toString()}`).emit("new_system_message", {
                  chatId,
                  message: savedMsg,
                });
                io.to(`user_${pid.toString()}`).emit("invoice_created_notify", {
                  chatId,
                  invoiceId: invoice._id,
                  storeName,
                  total: parseFloat(total),
                });
              }
            });
          }
        }
      } catch (chatErr) {
        // Don't fail invoice creation if chat message fails
        console.error("Chat system message error:", chatErr);
      }
    }

    // ── Send email to buyer ──
    const checkoutLink = `${process.env.FRONTEND_URL}/checkout/invoice/${invoice._id}/pay`;

    const senderDisplayName = store?.name
      ? store.name
      : `${req.user.firstName || ""} ${req.user.lastName || ""}`.trim() ||
        req.user.email.split("@")[0] ||
        "Seller";

    await sendEmail({
      to: buyer.email,
      type: "invoiceReceived",
      data: {
        buyerName:
          `${buyer.firstName || ""} ${buyer.lastName || ""}`.trim() ||
          "Customer",
        storeName: senderDisplayName,
        itemName: invoice.itemName,
        quantity: invoice.quantity,
        itemCost: formatCurrency(invoice.itemCost, "NGN"),
        deliveryCost: formatCurrency(invoice.deliveryCost, "NGN"),
        total: formatCurrency(invoice.total, "NGN"),
        estDelivery: invoice.estDelivery || "TBD",
        selectedDeliveryState: invoice.selectedDeliveryState || "N/A",
        note: invoice.note || "None",
        checkoutLink,
        expiresAt: invoice.expiresAt.toLocaleString("en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        }),
      },
    });

    // if (buyer.telegram_id) {
    //   const sellerName =
    //     `${req.user.firstName || ""} ${req.user.lastName || ""}`.trim() ||
    //     "a seller";
    //   await notifyInvoiceCreated(
    //     buyer.telegram_id,
    //     invoice._id,
    //     `📄 <b>New invoice from ${sellerName}</b>\n\n` +
    //       `Item: ${itemName}\n` +
    //       `Amount: ₦${total.toLocaleString()}\n\n` +
    //       `Tap below to review and pay securely.`,
    //   );
    // }

    res.status(201).json({
      message: "Invoice created and sent to buyer via email",
      invoiceId: invoice._id,
      invoice, // ← include full invoice so frontend can use _id
      roleUpgraded,
      newRole: roleUpgraded ? "vendor" : req.user.role,
    });
  } catch (err) {
    console.error("Create invoice error:", err);
    res
      .status(500)
      .json({ message: "Error creating invoice", error: err.message });
  }
};

const getCreatedInvoices = async (req, res) => {
  try {
    let invoices = await Invoice.find({ vendorId: req.user._id })
      .sort({ createdAt: -1 })
      .lean();

    // Manually populate store based on storeType
    invoices = await Promise.all(
      invoices.map(async (inv) => {
        let storeModel;
        if (inv.storeType === "factory") {
          storeModel = require("../models/FactoryStore");
        } else {
          storeModel = require("../models/Store");
        }

        const store = await storeModel
          .findById(inv.storeId)
          .select("name")
          .lean();
        return {
          ...inv,
          storeId: store ? { name: store.name } : { name: "Unknown Store" },
        };
      }),
    );

    res.json({ invoices });
  } catch (err) {
    console.error("Get created invoices error:", err);
    res.status(500).json({ message: "Error fetching created invoices" });
  }
};

// Same for getReceivedInvoices (copy the map logic)
// const getReceivedInvoices = async (req, res) => {
//   try {
//     let invoices = await Invoice.find({ buyerId: req.user._id })
//       .sort({ createdAt: -1 })
//       .populate("vendorId", "firstName lastName")
//       .populate({
//         path: "storeId",
//         select: "name",
//       })
//       .lean();

//     invoices = await Promise.all(
//       invoices.map(async (inv) => {
//         let storeModel =
//           inv.storeType === "factory"
//             ? require("../models/FactoryStore")
//             : require("../models/Store");

//         const store = await storeModel
//           .findById(inv.storeId)
//           .select("name")
//           .lean();
//         return {
//           ...inv,
//           storeId: store ? { name: store.name } : { name: "Unknown Store" },
//         };
//       }),
//     );

//     res.json({ invoices });
//   } catch (err) {
//     console.error("Get received invoices error:", err);
//     res.status(500).json({ message: "Error fetching received invoices" });
//   }
// };

const getReceivedInvoices = async (req, res) => {
  try {
    // Use lean() without populate on storeId so we keep the raw ID
    let invoices = await Invoice.find({ buyerId: req.user._id })
      .sort({ createdAt: -1 })
      .populate("vendorId", "firstName lastName")
      .lean();

    invoices = await Promise.all(
      invoices.map(async (inv) => {
        let storeData = null;

        if (inv.storeId) {
          const storeModel =
            inv.storeType === "factory"
              ? require("../models/FactoryStore")
              : require("../models/Store");

          const store = await storeModel
            .findById(inv.storeId)
            .select("name")
            .lean();

          storeData = store ? { name: store.name } : null;
        }

        return {
          ...inv,
          storeId: storeData || { name: "Unknown Store" },
        };
      }),
    );

    res.json({ invoices });
  } catch (err) {
    console.error("Get received invoices error:", err);
    res.status(500).json({ message: "Error fetching received invoices" });
  }
};

const getInvoiceById = async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id)
      .populate("vendorId", "firstName lastName email phoneNumber") // ← add phoneNumber
      .populate("buyerId", "firstName lastName email phoneNumber") // ← add this populate
      .populate("productId", "name category");

    if (!invoice) return res.status(404).json({ message: "Invoice not found" });

    if (invoice.storeId) {
      let storeModel =
        invoice.storeType === "factory"
          ? require("../models/FactoryStore")
          : require("../models/Store");

      const store = await storeModel
        .findById(invoice.storeId)
        .select("name")
        .lean();

      invoice.storeId = store
        ? { _id: invoice.storeId, name: store.name }
        : { _id: invoice.storeId };
    }

    // Ownership check — extract IDs safely from populated objects
    const vendorIdString =
      invoice.vendorId?._id?.toString() || invoice.vendorId?.toString();
    const buyerIdString =
      invoice.buyerId?._id?.toString() || invoice.buyerId?.toString();
    const userIdString = req.user._id.toString();

    if (vendorIdString !== userIdString && buyerIdString !== userIdString) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    res.json({ invoice });
  } catch (err) {
    console.error("Get invoice by ID error:", err);
    res.status(500).json({ message: "Error fetching invoice" });
  }
};

const markInvoiceAsSeen = async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);

    if (!invoice) {
      return res.status(404).json({ message: "Invoice not found" });
    }

    // Only the buyer can mark it as seen
    if (invoice.buyerId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    if (invoice.isSeenByBuyer) {
      return res.status(200).json({ message: "Already seen", invoice });
    }

    invoice.isSeenByBuyer = true;
    await invoice.save();

    res.status(200).json({ message: "Marked as seen", invoice });
  } catch (err) {
    console.error("Mark as seen error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = {
  createInvoice,
  getCreatedInvoices,
  getReceivedInvoices,
  getInvoiceById,
  markInvoiceAsSeen,
};
