const express = require("express");
const cors = require("cors");
const http = require("http");
const helmet = require("helmet"); 
const rateLimit = require("express-rate-limit");
const compression = require("compression");
const cookieParser = require("cookie-parser");
const requestIp = require("request-ip");
const jwt = require("jsonwebtoken");
const errorHandler = require("./middlewares/error");
const logger = require("./middlewares/logger");
const { Server } = require("socket.io");
const mongoose = require("mongoose");
const Support = require("./models/Support");
const Wallet = require("./models/Wallet");
const deviceFingerprintMiddleware = require("./middlewares/deviceFingerprint");
const Chat = require("./models/Chat");
const User = require("./models/User");

const app = express();

// Middleware
const allowedOrigins = [
  process.env.FRONTEND_URL,
  "http://localhost:3000",
  "http://localhost:4173",
  "https://www.guuzell.com",
  "https://guuzell-tg-app.vercel.app",
];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const isAllowedOrigin = (origin) => !!origin && allowedOrigins.includes(origin);
const getRequestOrigin = (req) => req.get("origin") || req.get("referer") || "";

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

app.set("io", io);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) {
        return callback(null, origin); // echo the origin
      }

      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  }),
);
app.use(express.json());
app.use(cookieParser());
app.use(helmet());
// app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 100 }));
const rateLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    return req.path === "/auth/refresh" || req.path.startsWith("/webhooks");
  },
  handler: (req, res) => {
    logger.warn({
      message: "Rate limit exceeded",
      ip: req.clientIp,
      path: req.path,
      method: req.method,
      userAgent: req.headers["user-agent"],
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      message: "Too many requests from this IP, please try again later.",
      retryAfter: 300, // 5 minutes = 300 seconds
    });
  },
});

app.use(rateLimiter);
app.use(compression());
app.use(requestIp.mw());
app.set("trust proxy", 1);

// Reject browser requests that are not coming from an allowed origin.
// Cookies are sent cross-site, so this acts as a CSRF guard for state-changing routes.
app.use((req, res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  if (req.path.startsWith("/webhooks") || req.path.startsWith("/api/webhook")) {
    return next();
  }

  // ── Allow requests carrying a Bearer token (IAB auth) ──
  if (req.headers.authorization?.startsWith("Bearer ")) return next();

  const origin = req.get("origin");
  const referer = req.get("referer");
  const candidate = origin || getRequestOrigin(req);

  if (origin && !isAllowedOrigin(origin)) {
    return res.status(403).json({ message: "Blocked by origin policy" });
  }

  if (!origin && referer) {
    try {
      const refererOrigin = new URL(referer).origin;
      if (!isAllowedOrigin(refererOrigin)) {
        return res.status(403).json({ message: "Blocked by origin policy" });
      }
    } catch {
      return res.status(403).json({ message: "Blocked by origin policy" });
    }
    return next();
  }

  if (!candidate) {
    return res.status(403).json({ message: "Blocked by origin policy" });
  }

  return next();
});

// HTTPS Redirect
app.use((req, res, next) => {
  if (!req.secure && process.env.NODE_ENV === "production") {
    return res.redirect(301, `https://${req.headers.host}${req.url}`);
  }
  next();
});

// === SOCKET.IO ===
const activeUsers = new Map();
app.set('activeUsers', activeUsers);

const parseSocketCookies = (cookieHeader = "") =>
  cookieHeader.split(";").reduce((cookies, pair) => {
    const [rawName, ...rawValueParts] = pair.split("=");
    const name = rawName?.trim();
    if (!name) return cookies;

    cookies[name] = decodeURIComponent(rawValueParts.join("=").trim() || "");
    return cookies;
  }, {});

const getSocketToken = (socket) => {
  const authToken =
    socket.handshake.auth?.token || socket.handshake.auth?.accessToken;
  if (authToken) return authToken;

  const authHeader = socket.handshake.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7);
  }

  const cookies = parseSocketCookies(socket.handshake.headers.cookie || "");
  return cookies.accessToken || cookies.refreshToken || null;
};

io.use(async (socket, next) => {
  const token = getSocketToken(socket);
  if (!token) {
    return next(new Error("Unauthorized"));
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findOne({ uid: decoded.uid }).lean();

    if (user && user.status !== "suspended") {
      socket.data.user = {
        _id: user._id.toString(),
        uid: user.uid,
        email: user.email,
        role: user.role,
        firstName: user.firstName,
        lastName: user.lastName,
      };
    } else {
      return next(new Error("Unauthorized"));
    }
  } catch (err) {
    logger.warn({
      message: "Socket auth failed",
      error: err.message,
      socketId: socket.id,
    });
    return next(new Error("Unauthorized"));
  }

  next();
});

// ==================== SINGLE CONNECTION HANDLER ====================
io.on("connection", (socket) => {
  logger.info({ message: "User connected", socketId: socket.id });

  // ── DISPUTE EVENTS (unchanged) ──
  socket.on("join_ticket", async ({ ticketId }) => {
    try {
      const ticket = await Support.findOne({ ticketId });
      if (!ticket) return socket.emit("error", { msg: "Not found" });

      const currentUser = socket.data.user;
      if (!currentUser?._id) {
        return socket.emit("error", { msg: "Unauthorized" });
      }

      const isParticipant =
        currentUser.role === "super-admin" ||
        (ticket.buyerId && ticket.buyerId._id.equals(currentUser._id)) ||
        (ticket.vendorId && ticket.vendorId._id.equals(currentUser._id)) ||
        ticket.guestEmail === currentUser.email;

      if (!isParticipant) return socket.emit("error", { msg: "Unauthorized" });

      socket.join(ticketId);
      activeUsers.set(socket.id, {
        userId: currentUser._id,
        role: currentUser.role,
        ticketId,
        type: "ticket",
      });

      const room = io.sockets.adapter.rooms.get(ticketId);
      const online = Array.from(room || [])
        .map((id) => activeUsers.get(id)?.role)
        .filter(Boolean);
      io.to(ticketId).emit("online_users", online);

      const label =
        currentUser.role === "buyer"
          ? "Buyer"
          : currentUser.role === "vendor"
            ? "Vendor"
            : "Admin";
      socket.to(ticketId).emit("user_joined", { role: label });
    } catch (err) {
      socket.emit("error", { msg: "Server error" });
    }
  });

  socket.on("mark_seen", ({ ticketId, messageId }) => {
    socket.to(ticketId).emit("message_seen", { messageId });
  });

  socket.on("typing", ({ ticketId, isTyping }) => {
    const user = activeUsers.get(socket.id);
    if (user)
      socket.to(ticketId).emit("user_typing", { role: user.role, isTyping });
  });

  // ── CHAT EVENTS ──
  socket.on("join_chat", async ({ chatId }) => {
    try {
      const currentUser = socket.data.user;
      if (!currentUser) {
        return socket.emit("error", { msg: "Unauthorized" });
      }

      const chat = await Chat.findById(chatId);
      if (
        !chat ||
        !chat.participantIds.some((id) => id.toString() === currentUser._id)
      ) {
        return socket.emit("error", { msg: "Unauthorized" });
      }

      socket.join(`chat_${chatId}`);
      activeUsers.set(socket.id, {
        userId: currentUser._id,
        chatId,
        type: "chat",
      });

      const roomSockets = Array.from(
        io.sockets.adapter.rooms.get(`chat_${chatId}`) || [],
      );
      const onlineUserIds = [
        ...new Set(
          roomSockets
            .map((id) => activeUsers.get(id)?.userId)
            .filter(Boolean)
            .map((id) => id.toString()),
        ),
      ];
      // Emit to room (for ChatWindow)
      io.to(`chat_${chatId}`).emit("online_users_chat", onlineUserIds);
      // Also emit the named event that ChatSocketContext listens to
      io.to(`chat_${chatId}`).emit("online_users_chat_update", {
        chatId,
        userIds: onlineUserIds,
      });
    } catch (err) {
      socket.emit("error", { msg: "Server error" });
    }
  });

  socket.on("mark_seen_chat", async ({ chatId }) => {
    const user = activeUsers.get(socket.id);
    if (!user || user.type !== "chat") return;
    try {
      const chat = await Chat.findById(chatId);
      if (chat) {
        chat.unreadCount.set(user.userId.toString(), 0);
        // Mark all messages from the other party as seen
        let updated = false;
        chat.messages.forEach((msg) => {
          if (
            msg.senderId?.toString() !== user.userId.toString() &&
            msg.status !== "seen"
          ) {
            msg.status = "seen";
            updated = true;
          }
        });
        if (updated) await chat.save();
      }
      socket
        .to(`chat_${chatId}`)
        .emit("messages_seen_chat", { userId: user.userId });
    } catch (err) {
      logger.error({ message: "mark_seen_chat error", error: err.message });
    }
  });

  // Track user online status globally (not just per chat room)
  socket.on("user_online", ({ userId }) => {
    const currentUser = socket.data.user;
    if (!currentUser) return;
    // Join personal room so we can always reach this user
    socket.join(`user_${currentUser._id}`);
    if (!activeUsers.get(socket.id)) {
      activeUsers.set(socket.id, { userId: currentUser._id, type: "online" });
    }
  });

  // TYPING
  socket.on("typing_chat", ({ chatId, isTyping }) => {
    const user = activeUsers.get(socket.id);
    if (!user || user.type !== "chat") return;

    // To the other person in chat window
    socket.to(`chat_${chatId}`).emit("user_typing_chat", { isTyping });

    // Globally for ChatList
    socket.broadcast.emit("typing_chat_global", { chatId, isTyping });
  });

  socket.on(
    "send_system_message",
    async ({ chatId, systemType, text, relatedInvoiceId }) => {
      const currentUser = socket.data.user;
      if (!currentUser) {
        return socket.emit("error", { msg: "Unauthorized" });
      }

      const chat = await Chat.findById(chatId);
      if (
        !chat ||
        !chat.participantIds.some((id) => id.toString() === currentUser._id)
      ) {
        return socket.emit("error", { msg: "Unauthorized" });
      }

      const systemMsg = {
        senderId: null,
        text,
        isSystem: true,
        systemType,
        relatedInvoiceId,
        createdAt: new Date(),
      };
      if (chat) {
        chat.messages.push(systemMsg);
        chat.lastMessage = {
          text: text.length > 70 ? text.substring(0, 67) + "..." : text,
          senderId: null,
          sentAt: new Date(),
        };
        await chat.save();
      }
      io.to(`chat_${chatId}`).emit("new_system_message", {
        chatId,
        message: systemMsg,
      });
    },
  );

  // ── SHARED DISCONNECT ──
  socket.on("disconnect", () => {
    const user = activeUsers.get(socket.id);
    if (!user) return;

    if (user.type === "chat" && user.chatId) {
      const lastSeenTime = new Date();

      // ✅ Persist to DB
      User.findByIdAndUpdate(user.userId, { lastSeen: lastSeenTime }).catch(
        (error) => {
          logger.error({
            message: "Failed to persist lastSeen",
            error: error.message,
          });
        },
      );

      const roomSockets = Array.from(
        io.sockets.adapter.rooms.get(`chat_${user.chatId}`) || [],
      ).filter((id) => id !== socket.id);

      const onlineUserIds = [
        ...new Set(
          roomSockets
            .map((id) => activeUsers.get(id)?.userId)
            .filter(Boolean)
            .map((id) => id.toString()),
        ),
      ];

      // Emit updated online users to room
      io.to(`chat_${user.chatId}`).emit("online_users_chat", onlineUserIds);
      io.to(`chat_${user.chatId}`).emit("online_users_chat_update", {
        chatId: user.chatId,
        userIds: onlineUserIds,
      });

      // Emit last seen to everyone in this chat
      io.to(`chat_${user.chatId}`).emit("user_last_seen", {
        userId: user.userId,
        lastSeen: lastSeenTime.toISOString(),
      });
    } else if (user.ticketId) {
      const label =
        user.role === "buyer"
          ? "Buyer"
          : user.role === "vendor"
            ? "Vendor"
            : "Admin";
      io.to(user.ticketId).emit("user_left", { role: label });
    }

    activeUsers.delete(socket.id);
  });
});

// === SOCKET.IO ===
// const activeUsers = new Map();

// // DISPUTE SOCKET
// io.on("connection", (socket) => {
//   console.log("User connected:", socket.id);

//   socket.on("join_ticket", async ({ ticketId, userId, role }) => {
//     try {
//       const Support = require("./models/Support");
//       const ticket = await Support.findOne({ ticketId });
//       if (!ticket) return socket.emit("error", { msg: "Not found" });

//       const isParticipant =
//         role === "super-admin" ||
//         (ticket.buyerId && ticket.buyerId._id.equals(userId)) ||
//         (ticket.vendorId && ticket.vendorId._id.equals(userId)) ||
//         ticket.guestEmail === userId;

//       if (!isParticipant) return socket.emit("error", { msg: "Unauthorized" });

//       socket.join(ticketId);
//       const userInfo = { userId, role, ticketId };
//       activeUsers.set(socket.id, userInfo);

//       // === ONLINE USERS ===
//       const room = io.sockets.adapter.rooms.get(ticketId);
//       const online = Array.from(room || [])
//         .map((id) => activeUsers.get(id)?.role)
//         .filter(Boolean);
//       io.to(ticketId).emit("online_users", online);

//       // === ONE JOIN TOAST PER ROLE ===
//       const label =
//         role === "buyer" ? "Buyer" : role === "vendor" ? "Vendor" : "Admin";
//       socket.to(ticketId).emit("user_joined", { role: label });
//     } catch (err) {
//       socket.emit("error", { msg: "Server error" });
//     }
//   });

//   socket.on("mark_seen", ({ ticketId, messageId }) => {
//     // Broadcast to all in room except sender
//     socket.to(ticketId).emit("message_seen", { messageId });
//   });

//   socket.on("typing", ({ ticketId, isTyping }) => {
//     const user = activeUsers.get(socket.id);
//     if (user) {
//       socket.to(ticketId).emit("user_typing", { role: user.role, isTyping });
//     }
//   });

//   socket.on("disconnect", () => {
//     const user = activeUsers.get(socket.id);
//     if (user) {
//       const label =
//         user.role === "buyer"
//           ? "Buyer"
//           : user.role === "vendor"
//             ? "Vendor"
//             : "Admin";
//       io.to(user.ticketId).emit("user_left", { role: label });
//       activeUsers.delete(socket.id);
//     }
//   });
// });

// // CHAT SOCCKET

// io.on("connection", (socket) => {
//   console.log("User connected:", socket.id);

//   // ==================== CHAT EVENTS ====================

//   // Join a normal buyer-vendor chat
//   // socket.on("join_chat", async ({ chatId, userId, role }) => {
//   //   try {
//   //     const chat = await Chat.findById(chatId);
//   //     if (!chat) return socket.emit("error", { msg: "Chat not found" });

//   //     const isParticipant = chat.participantIds.some(id => id.toString() === userId.toString());
//   //     if (!isParticipant) return socket.emit("error", { msg: "Unauthorized" });

//   //     socket.join(`chat_${chatId}`);

//   //     activeUsers.set(socket.id, { userId, role, chatId, type: "chat" });

//   //     // Notify others in the room
//   //     socket.to(`chat_${chatId}`).emit("user_joined_chat", { role });
//   //   } catch (err) {
//   //     socket.emit("error", { msg: "Server error" });
//   //   }
//   // });

//   socket.on("join_chat", async ({ chatId, userId }) => {
//     try {
//       const chat = await Chat.findById(chatId);
//       if (!chat || !chat.participantIds.some(id => id.toString() === userId.toString())) {
//         return socket.emit("error", { msg: "Unauthorized" });
//       }

//       socket.join(`chat_${chatId}`);
//       activeUsers.set(socket.id, { userId, chatId, type: "chat" });

//       // Send current online users
//       const roomUsers = Array.from(io.sockets.adapter.rooms.get(`chat_${chatId}`) || []);
//       const onlineRoles = roomUsers
//         .map(id => activeUsers.get(id)?.userId)
//         .filter(Boolean);

//       io.to(`chat_${chatId}`).emit("online_users_chat", onlineRoles.length > 1 ? ["buyer", "vendor"] : ["buyer"]);
//     } catch (err) {
//       socket.emit("error", { msg: "Server error" });
//     }
//   });

//   // Send normal message
//   socket.on("send_chat_message", async ({ chatId, text, files }) => {
//     const user = activeUsers.get(socket.id);
//     if (!user || user.type !== "chat") return;

//     const messageData = {
//       senderId: user.userId,
//       text,
//       files: files || [],
//       createdAt: new Date(),
//       isSystem: false
//     };

//     // Save to database
//     const chat = await Chat.findById(chatId);
//     if (chat) {
//       chat.messages.push(messageData);
//       chat.lastMessage = { text: text || "Sent media", senderId: user.userId, sentAt: new Date() };

//       const otherId = chat.participantIds.find(id => id.toString() !== user.userId.toString());
//       if (otherId) {
//         const count = chat.unreadCount.get(otherId.toString()) || 0;
//         chat.unreadCount.set(otherId.toString(), count + 1);
//       }
//       await chat.save();
//     }

//     // Broadcast to room
//     io.to(`chat_${chatId}`).emit("new_chat_message", {
//       chatId,
//       message: messageData
//     });
//   });

//   // ==================== SYSTEM MESSAGE (Guuzell Escrow) ====================
//   socket.on("send_system_message", async ({ chatId, systemType, text, relatedInvoiceId }) => {
//     const systemMsg = {
//       senderId: null,
//       text,
//       isSystem: true,
//       systemType,
//       relatedInvoiceId,
//       createdAt: new Date()
//     };

//     const chat = await Chat.findById(chatId);
//     if (chat) {
//       chat.messages.push(systemMsg);
//       chat.lastMessage = {
//         text: text.length > 70 ? text.substring(0, 67) + "..." : text,
//         senderId: null,
//         sentAt: new Date()
//       };
//       await chat.save();
//     }

//     io.to(`chat_${chatId}`).emit("new_system_message", {
//       chatId,
//       message: systemMsg
//     });
//   });

//   // Typing indicator
//   socket.on("typing_chat", ({ chatId, isTyping }) => {
//     const user = activeUsers.get(socket.id);
//     if (user) {
//       socket.to(`chat_${chatId}`).emit("user_typing_chat", {
//         role: user.role,
//         isTyping
//       });
//     }
//   });

//   // Mark messages as seen
//   socket.on("mark_seen_chat", async ({ chatId }) => {
//     const user = activeUsers.get(socket.id);
//     if (!user) return;

//     const chat = await Chat.findById(chatId);
//     if (chat) {
//       chat.unreadCount.set(user.userId.toString(), 0);
//       await chat.save();
//     }

//     socket.to(`chat_${chatId}`).emit("messages_seen_chat", { userId: user.userId });
//   });

//   // Disconnect
//   socket.on("disconnect", () => {
//     const user = activeUsers.get(socket.id);
//     if (user && user.type === "chat") {
//       socket.to(`chat_${user.chatId}`).emit("user_left_chat", { role: user.role });
//     }
//     activeUsers.delete(socket.id);
//   });
// });

// Routes

app.get("/", (req, res) => res.send("Welcome to Khalifa Complex API"));
app.use("/auth", deviceFingerprintMiddleware, require("./routes/auth"));
app.use("/api/user", require("./routes/api/users"));
app.use("/api/vendor", require("./routes/api/vendor"));
app.use("/api/dashboard", require("./routes/api/dashboard"));
app.use("/api/cart", require("./routes/api/cart"));
app.use("/api/orders", require("./routes/api/order"));
app.use("/api/wallet", require("./routes/api/wallet"));
app.use("/api/withdrawal", require("./routes/api/withdrawal"));
app.use("/api/verification", require("./routes/api/verification"));
app.use("/api/fees", require("./routes/api/fee"));
app.use("/api/payout", require("./routes/api/payout"));
app.use("/api/support", require("./routes/api/support"));
app.use("/api/coupons", require("./routes/api/couponRoutes"));
app.use("/api/favorites", require("./routes/api/favorites"));
app.use("/api/review", require("./routes/api/review"));
app.use("/api/admin/vendors", require("./routes/api/adminVendor"));
app.use("/api/admin/buyers", require("./routes/api/adminBuyer"));
app.use("/api/webhook", require("./routes/api/webhooks"));
app.use("/api/service", require("./routes/api/serviceAccount"));
app.use("/api/bank-accounts", require("./routes/api/bankAccounts"));
app.use("/api/nubapi", require("./routes/api/nubapi"));
app.use("/api/fraud", require("./routes/api/adminFraud"));
app.use("/api/factories", require("./routes/api/factoryRoutes"));
app.use("/api/errand", require("./routes/api/serviceOrder"));
app.use("/api/sub", require("./routes/api/sub"));
app.use("/api/chat", require("./routes/api/chat"));
app.use("/api/referral", require("./routes/api/referralRoutes"));
app.use("/api/urgent-requests", require("./routes/api/urgentRequestsRoute"));

app.use(errorHandler);

module.exports = { server };
