const Chat = require("../models/Chat");
const User = require("../models/User");
const Store = require("../models/Store");
const FactoryStore = require("../models/FactoryStore");
const { sendEmail } = require("../services/emailService");
const Urgentrequest = require("../models/Urgentrequest");

const populateStoreId = async (chats) => {
  const chatArray = Array.isArray(chats) ? chats : [chats];
  for (const chat of chatArray) {
    if (!chat.storeId) continue;
    let store = await Store.findById(chat.storeId)
      .select("name images logo vendor") // ← add vendor
      .lean();
    if (!store) {
      store = await FactoryStore.findById(chat.storeId)
        .select("name images owner  businessType") 
        .lean();
      // Normalize: expose as 'vendor' so frontend code is consistent
      if (store) store.vendor = store.owner;
    }
    chat.storeId = store || null;
  }
  return Array.isArray(chats) ? chatArray : chatArray[0];
};

const createOrGetChat = async (req, res) => {
  const { otherUserId, storeId } = req.body;
  const currentUserId = req.user._id;

  if (!otherUserId || otherUserId.toString() === currentUserId.toString()) {
    return res.status(400).json({ msg: "You can not chat yourself" });
  }

  if (!storeId) {
    return res.status(400).json({ msg: "storeId is required" });
  }

  try {
    // Check normal store first, then factory store
    let store = await Store.findById(storeId);
    let isFactory = false;

    if (!store) {
      store = await FactoryStore.findById(storeId);
      if (store) isFactory = true;
    }

    if (!store) return res.status(404).json({ msg: "Store not found" });

    // Factory uses 'owner', normal store uses 'vendor'
    const storeOwnerId = isFactory ? store.owner : store.vendor;

    // Determine buyer/vendor roles
    let buyerId, sellerId;
    if (storeOwnerId.toString() === otherUserId.toString()) {
      buyerId = currentUserId;
      sellerId = otherUserId;
    } else if (storeOwnerId.toString() === currentUserId.toString()) {
      buyerId = otherUserId;
      sellerId = currentUserId;
    } else {
      return res
        .status(403)
        .json({ msg: "Store does not belong to either participant" });
    }

    const sortedIds = [currentUserId.toString(), otherUserId.toString()].sort();
    const chatKey = `${sortedIds[0]}_${sortedIds[1]}_${storeId}`;

    // Find existing chat
    let chat = await Chat.findOne({ chatKey })
      .populate("participants.userId", "firstName lastName email role")
      .lean();

    if (chat) {
      await populateStoreId(chat);
      return res.json(chat);
    }

    // Verify both users exist
    const [currentUser, otherUser] = await Promise.all([
      User.findById(currentUserId),
      User.findById(otherUserId),
    ]);
    if (!currentUser || !otherUser) {
      return res.status(404).json({ msg: "User not found" });
    }

    // Create new chat
    chat = new Chat({
      participants: [
        { userId: buyerId, role: "buyer" },
        { userId: sellerId, role: "vendor" },
      ],
      participantIds: sortedIds,
      storeId,
      chatKey,
      messages: [],
      unreadCount: new Map([
        [currentUserId.toString(), 0],
        [otherUserId.toString(), 0],
      ]),
    });

    await chat.save();

    const populatedChat = await Chat.findById(chat._id)
      .populate("participants.userId", "firstName lastName email role")
      .lean();

    await populateStoreId(populatedChat);
    res.status(201).json(populatedChat);
  } catch (err) {
    console.error("createOrGetChat error:", err);
    res.status(500).json({ msg: "Server error" });
  }
};


// GET OR CREATE SUPPORT CHAT
const getOrCreateSupportChat = async (req, res) => {
  const userId = req.user._id.toString();
  const admin = await User.findOne({ role: 'super-admin', status: 'active' }).lean();
  if (!admin) return res.status(503).json({ msg: 'Support unavailable' });

  const adminId = admin._id.toString();
  const chatKey = `support_${[userId, adminId].sort().join('_')}`;

  let chat = await Chat.findOne({ chatKey })
    .populate('participants.userId', 'firstName lastName role')
    .lean();

  if (!chat) {
    const newChat = await Chat.create({
      chatType: 'support',
      chatKey,
      participants: [
        { userId, role: 'buyer' },
        { userId: adminId, role: 'vendor' },
      ],
      participantIds: [userId, adminId].sort(),
      unreadCount: new Map([[userId, 0], [adminId, 0]]),
    });
    chat = await Chat.findById(newChat._id)
      .populate('participants.userId', 'firstName lastName role')
      .lean();
  }

  res.json(chat);
};

// GET OR CREATE TRADE CHAT  
const getOrCreateTradeChat = async (req, res) => {
  try {
    const requesterId = req.user._id.toString();
    const { urgentRequestId } = req.body;
 
    if (!urgentRequestId) {
      return res.status(400).json({ msg: 'urgentRequestId is required' });
    }
 
    const post = await Urgentrequest.findById(urgentRequestId)
      .populate('postedBy', 'firstName lastName')
      .lean();
 
    if (!post) return res.status(404).json({ msg: 'Post not found' });
    if (post.approvalStatus !== 'approved') {
      return res.status(400).json({ msg: 'Post is not active' });
    }
 
    const posterId = post.postedBy._id.toString();
 
    // Can't chat your own post
    if (posterId === requesterId) {
      return res.status(400).json({ msg: "You can't chat your own post" });
    }
 
    // Deterministic key: sorted user IDs + post ID
    const sortedIds = [requesterId, posterId].sort();
    const chatKey = `trade_${sortedIds[0]}_${sortedIds[1]}`; 
    // const chatKey = `trade_${sortedIds[0]}_${sortedIds[1]}_${urgentRequestId}`;
 
    // Return existing chat if found
    let chat = await Chat.findOne({ chatKey })
      .populate('participants.userId', 'firstName lastName role')
      .lean();
 
    if (chat) return res.json(chat);
 
    // Snippet for chat list preview
    const snippet = post.text.length > 60
      ? post.text.slice(0, 57) + '…'
      : post.text;
 
    // Create new trade chat
    const newChat = await Chat.create({
      chatType: 'trade',
      chatKey,
      urgentRequestId: post._id,
      urgentRequestSnippet: snippet,
      tradePosterId: post.postedBy._id,
      participants: [
        { userId: requesterId, role: 'buyer' },   // person who clicked Chat
        { userId: posterId,    role: 'vendor' },   // post author
      ],
      participantIds: sortedIds,
      unreadCount: new Map([
        [requesterId, 0],
        [posterId,    0],
      ]),
    });
 
    chat = await Chat.findById(newChat._id)
      .populate('participants.userId', 'firstName lastName role')
      .lean();
 
    res.status(201).json(chat);
  } catch (err) {
    console.error('getOrCreateTradeChat error:', err);
    res.status(500).json({ msg: 'Server error' });
  }
};

// ====================== SEND MESSAGE ======================
const sendMessage = async (req, res) => {
  const { chatId } = req.params;
  const { text, attachments = [] } = req.body;
  const senderId = req.user._id;

  if (!text && attachments.length === 0) {
    return res.status(400).json({ msg: "Message cannot be empty" });
  }

  try {
    // ← Remove .populate('storeId', 'name') — fetch plain doc
    const chat = await Chat.findById(chatId);
    if (!chat) return res.status(404).json({ msg: "Chat not found" });

    const isParticipant = chat.participantIds.some(
      (id) => id.toString() === senderId.toString(),
    );
    if (!isParticipant) return res.status(403).json({ msg: "Not authorized" });

    // ← Get store name manually — check both Store and FactoryStore
    let storeName = null;
    if (chat.storeId) {
      const s =
        (await Store.findById(chat.storeId).select("name").lean()) ||
        (await FactoryStore.findById(chat.storeId).select("name").lean());
      storeName = s?.name || null;
    }

    const message = {
      senderId,
      text: text?.trim(),
      attachments,
      createdAt: new Date(),
      status: "sent",
    };

    chat.messages.push(message);
    chat.lastMessage = {
      text: text?.trim() || "Sent media",
      senderId,
      sentAt: new Date(),
    };

    const otherUserId = chat.participantIds.find(
      (id) => id.toString() !== senderId.toString(),
    );
    if (otherUserId) {
      const count = chat.unreadCount.get(otherUserId.toString()) || 0;
      chat.unreadCount.set(otherUserId.toString(), count + 1);
    }

    await chat.save();

    const savedMessage = chat.messages[chat.messages.length - 1];

    const sender = await User.findById(senderId)
      .select("firstName lastName")
      .lean();
    const senderName = sender
      ? `${sender.firstName || ""} ${sender.lastName || ""}`.trim()
      : "Someone";

    // Find out if sender is the vendor in this chat
    const senderParticipant = chat.participants.find(
      (p) => p.userId.toString() === senderId.toString(),
    );
    const senderIsVendor = senderParticipant?.role === "vendor";

    // Build displayName: store name if vendor is sending, real name if buyer is sending
    const displayName = senderIsVendor ? storeName || senderName : senderName;

    const io = req.app.get("io");
    if (io) {
      const chatRoom =
        io.sockets.adapter.rooms.get(`chat_${chatId}`) || new Set();
      const payload = {
        chatId,
        message: savedMessage,
        senderName: displayName,
        storeName,
      };

      io.to(`chat_${chatId}`).emit("new_chat_message", payload);

      chat.participantIds.forEach((pid) => {
        const userRoom = io.sockets.adapter.rooms.get(`user_${pid.toString()}`);
        if (!userRoom) return;
        const alreadyInChat = [...userRoom].some((socketId) =>
          chatRoom.has(socketId),
        );
        if (!alreadyInChat) {
          io.to(`user_${pid.toString()}`).emit("new_chat_message", payload);
        }
      });
    }

    // ── Email notification if recipient is offline ────────────────
try {
  // Check if recipient is currently in the chat room
   const activeUsers = req.app.get('activeUsers');
  const chatRoom = io?.sockets?.adapter?.rooms?.get(`chat_${chatId}`) || new Set();
  const recipientSocketsInRoom = Array.from(chatRoom).filter((socketId) => {
    const socketUser = activeUsers?.get(socketId);
    return socketUser?.userId?.toString() === otherUserId?.toString();
  });
  const recipientIsOnline = recipientSocketsInRoom.length > 0;

  if (!recipientIsOnline && otherUserId) {
    const recipient = await User.findById(otherUserId).select('email firstName lastName').lean();
    if (recipient?.email) {
      const isSupportChat = chat.chatType === 'support';
      const chatUrl = `${process.env.FRONTEND_URL}/chat/${chatId}`;

      await sendEmail({
        to: recipient.email,
        type: 'chat_message',
        data: {
          recipientName: `${recipient.firstName || ''} ${recipient.lastName || ''}`.trim() || 'there',
          senderName: isSupportChat && senderIsVendor ? 'Guuzell Team' : displayName,
          storeName: storeName || null,
          text: text?.trim() || null,
          hasMedia: attachments.length > 0,
          chatUrl,
        },
      }).catch((err) => console.error('[Email] chat_message failed:', err.message));
    }
  }
} catch (err) {
  console.error('[Email] chat notification error:', err.message);
}

    res.json({ success: true, message: savedMessage });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: "Server error" });
  }
};

const getUserChats = async (req, res) => {
  try {
    const chats = await Chat.find({ participantIds: req.user._id })
      .populate("participants.userId", "firstName lastName email role lastSeen")
      .sort({ updatedAt: -1 })
      .lean();

    await populateStoreId(chats);
    res.json(chats);
  } catch (err) {
    res.status(500).json({ msg: "Server error" });
  }
};

const getChatMessages = async (req, res) => {
  const { chatId } = req.params;
  const userId = req.user._id;
  try {
    const chat = await Chat.findById(chatId)
      .populate("participants.userId", "firstName lastName email role lastSeen")
      .lean();

    if (!chat) return res.status(404).json({ msg: "Chat not found" });
    if (
      !chat.participantIds.some((id) => id.toString() === userId.toString())
    ) {
      return res.status(403).json({ msg: "Not authorized" });
    }

    await populateStoreId(chat);

    // Update unread count (can't use lean for this, do separately)
    await Chat.findByIdAndUpdate(chatId, {
      $set: { [`unreadCount.${userId.toString()}`]: 0 },
    });

    res.json(chat);
  } catch (err) {
    res.status(500).json({ msg: "Server error" });
  }
};

// ====================== ADD SYSTEM MESSAGE ======================
const addSystemMessage = async (
  chatId,
  systemType,
  text,
  relatedInvoiceId = null,
) => {
  try {
    const chat = await Chat.findById(chatId);
    if (!chat) return null;

    const systemMsg = {
      senderId: null,
      text,
      isSystem: true,
      systemType,
      relatedInvoiceId,
      createdAt: new Date(),
    };

    chat.messages.push(systemMsg);
    chat.lastMessage = {
      text: text.length > 70 ? text.substring(0, 67) + "..." : text,
      senderId: null,
      sentAt: new Date(),
    };

    await chat.save();

    // Emit real-time
    const io = require("../server").io || global.io; // or app.get('io')
    if (io) {
      io.to(`chat_${chatId}`).emit("new_system_message", {
        chatId,
        message: systemMsg,
      });
    }

    return systemMsg;
  } catch (err) {
    console.error("addSystemMessage error:", err);
    return null;
  }
};

module.exports = {
  createOrGetChat,
  getOrCreateSupportChat,
  getOrCreateTradeChat, 
  sendMessage,
  getUserChats,
  getChatMessages,
  addSystemMessage,
};

// const Chat = require('../models/Chat');
// const User = require('../models/User');
// const Store = require('../models/Store');

// // ====================== CREATE OR GET CHAT ======================
// const createOrGetChat = async (req, res) => {
//   const { otherUserId, storeId } = req.body;
//   const currentUserId = req.user._id;

//   if (!otherUserId || otherUserId.toString() === currentUserId.toString()) {
//     return res.status(400).json({ msg: "You can not chat yourself" });
//   }

//   if (!storeId) {
//     return res.status(400).json({ msg: "storeId is required" });
//   }

//   try {
//     // Verify store exists and belongs to otherUser
//     const store = await Store.findById(storeId);
//     if (!store) return res.status(404).json({ msg: "Store not found" });

//     // Determine buyer/vendor roles
//     let buyerId, sellerId;
//     if (store.vendor.toString() === otherUserId.toString()) {
//       buyerId = currentUserId;
//       sellerId = otherUserId;
//     } else if (store.vendor.toString() === currentUserId.toString()) {
//       buyerId = otherUserId;
//       sellerId = currentUserId;
//     } else {
//       return res.status(403).json({ msg: "Store does not belong to either participant" });
//     }

//     const sortedIds = [currentUserId.toString(), otherUserId.toString()].sort();

//     // Find chat by BOTH participants AND storeId — one chat per store
//     let chat = await Chat.findOne({
//       participantIds: sortedIds,
//       storeId: storeId
//     })
//     .populate('participants.userId', 'firstName lastName email role')
//     .populate('storeId', 'name images logo');

//     if (chat) return res.json(chat);

//     // Verify both users exist
//     const [currentUser, otherUser] = await Promise.all([
//       User.findById(currentUserId),
//       User.findById(otherUserId)
//     ]);
//     if (!currentUser || !otherUser) {
//       return res.status(404).json({ msg: "User not found" });
//     }

//     // Create new chat
//     chat = new Chat({
//       participants: [
//         { userId: buyerId, role: "buyer" },
//         { userId: sellerId, role: "vendor" }
//       ],
//       participantIds: sortedIds,
//       storeId: storeId,           // ← top-level store reference
//       messages: [],
//       unreadCount: new Map([
//         [currentUserId.toString(), 0],
//         [otherUserId.toString(), 0]
//       ])
//     });

//     await chat.save();

//     const populatedChat = await Chat.findById(chat._id)
//       .populate('participants.userId', 'firstName lastName email role')
//       .populate('storeId', 'name image logo');

//     res.status(201).json(populatedChat);

//   } catch (err) {
//     console.error("createOrGetChat error:", err);
//     res.status(500).json({ msg: "Server error" });
//   }
// };

// // ====================== SEND MESSAGE ======================
// const sendMessage = async (req, res) => {
//   const { chatId } = req.params;
//   const { text, attachments = [] } = req.body;
//   const senderId = req.user._id;

//   if (!text && attachments.length === 0) {
//     return res.status(400).json({ msg: "Message cannot be empty" });
//   }

//   try {
//     const chat = await Chat.findById(chatId).populate('storeId', 'name');
//     if (!chat) return res.status(404).json({ msg: "Chat not found" });

//     const isParticipant = chat.participantIds.some(id => id.toString() === senderId.toString());
//     if (!isParticipant) return res.status(403).json({ msg: "Not authorized" });

//     const message = {
//       senderId,
//       text: text?.trim(),
//        attachments,
//       createdAt: new Date(),
//       status: "sent"
//     };

//     chat.messages.push(message);
//     chat.lastMessage = {
//       text: text?.trim() || "Sent media",
//       senderId,
//       sentAt: new Date()
//     };

//     const otherUserId = chat.participantIds.find(id => id.toString() !== senderId.toString());
//     if (otherUserId) {
//       const count = chat.unreadCount.get(otherUserId.toString()) || 0;
//       chat.unreadCount.set(otherUserId.toString(), count + 1);
//     }

//     await chat.save();

//     // Get the saved message with its real _id
//     const savedMessage = chat.messages[chat.messages.length - 1];

//     // ✅ Emit to BOTH parties via socket (only other party gets new_chat_message)
//     // const io = req.app.get("io");
//     // if (io) {
//     //   io.to(`chat_${chatId}`).emit("new_chat_message", {
//     //     chatId,
//     //     message: savedMessage
//     //   });
//     // }

//     // Fetch sender name for toast preview
// const sender = await User.findById(senderId).select('firstName lastName').lean();
// const senderName = sender ? `${sender.firstName || ''} ${sender.lastName || ''}`.trim() : 'Someone';

//     const io = req.app.get("io");
// if (io) {
//   // Get socket IDs currently in the chat room
//   const chatRoom = io.sockets.adapter.rooms.get(`chat_${chatId}`) || new Set();

//    const payload = { chatId, message: savedMessage, senderName, storeName: chat.storeId?.name || null };

//   // Emit to chat room (handles users currently viewing the chat)
//   io.to(`chat_${chatId}`).emit("new_chat_message", payload);

//   // Emit to personal rooms ONLY for participants NOT in the chat room
//   chat.participantIds.forEach((pid) => {
//     const userRoom = io.sockets.adapter.rooms.get(`user_${pid.toString()}`);
//     if (!userRoom) return; // user not connected at all

//     // Check if any of this user's sockets are already in the chat room
//     const alreadyInChat = [...userRoom].some(socketId => chatRoom.has(socketId));
//     if (!alreadyInChat) {
//       io.to(`user_${pid.toString()}`).emit("new_chat_message", payload);
//     }
//   });
// }

//     res.json({ success: true, message: savedMessage });
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ msg: "Server error" });
//   }
// };

// const getUserChats = async (req, res) => {
//   try {
//     const chats = await Chat.find({ participantIds: req.user._id })
//       .populate('participants.userId', 'firstName lastName email role lastSeen')
//       .populate('storeId', 'name images logo')   // ← top-level now
//       .sort({ updatedAt: -1 });
//     res.json(chats);
//   } catch (err) {
//     res.status(500).json({ msg: "Server error" });
//   }
// };

// const getChatMessages = async (req, res) => {
//   const { chatId } = req.params;
//   const userId = req.user._id;
//   try {
//     const chat = await Chat.findById(chatId)
//       .populate('participants.userId', 'firstName lastName email role lastSeen')
//       .populate('storeId', 'name images logo');   // ← top-level now

//     if (!chat) return res.status(404).json({ msg: "Chat not found" });
//     if (!chat.participantIds.some(id => id.toString() === userId.toString())) {
//       return res.status(403).json({ msg: "Not authorized" });
//     }

//     chat.unreadCount.set(userId.toString(), 0);
//     await chat.save();
//     res.json(chat);
//   } catch (err) {
//     res.status(500).json({ msg: "Server error" });
//   }
// };

// // ====================== ADD SYSTEM MESSAGE ======================
// const addSystemMessage = async (chatId, systemType, text, relatedInvoiceId = null) => {
//   try {
//     const chat = await Chat.findById(chatId);
//     if (!chat) return null;

//     const systemMsg = {
//       senderId: null,
//       text,
//       isSystem: true,
//       systemType,
//       relatedInvoiceId,
//       createdAt: new Date()
//     };

//     chat.messages.push(systemMsg);
//     chat.lastMessage = {
//       text: text.length > 70 ? text.substring(0, 67) + "..." : text,
//       senderId: null,
//       sentAt: new Date()
//     };

//     await chat.save();

//     // Emit real-time
//     const io = require('../server').io || global.io; // or app.get('io')
//     if (io) {
//       io.to(`chat_${chatId}`).emit("new_system_message", {
//         chatId,
//         message: systemMsg
//       });
//     }

//     return systemMsg;
//   } catch (err) {
//     console.error("addSystemMessage error:", err);
//     return null;
//   }
// };

// module.exports = {
//   createOrGetChat,
//   sendMessage,
//   getUserChats,
//   getChatMessages,
//   addSystemMessage
// };
