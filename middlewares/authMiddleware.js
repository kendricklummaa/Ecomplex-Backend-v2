const jwt = require("jsonwebtoken");
const User = require("../models/User");
const logger = require("./logger");

const verifyToken = async (req, res, next) => {
  // Try cookie first (for web app), then Authorization header (for Telegram)
  let token = req.cookies.accessToken;

  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.substring(7);
    }
  }

  if (!token) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findOne({ uid: decoded.uid }).lean();

    if (!user) {
      return res
        .status(401)
        .json({ message: "Session expired, please log in" });
    }

    if (user.status === "suspended") {
      return res.status(403).json({ message: "Account suspended" });
    }

    req.user = {
      _id: user._id,
      uid: user.uid,
      email: user.email,
      role: user.role,
      isAdmin: Boolean(user.isAdmin || user.role === "super-admin"),
      firstName: user.firstName,
      lastName: user.lastName,
    };
    next();
  } catch (err) {
    logger.error({ message: "Invalid token", error: err.message });
    return res.status(401).json({ message: "Invalid token" });
  }
};

const checkSession = async (req, res, next) => {
  if (!req.user) return next();

  // ✅ IAB users send Bearer token, they have no sessionData cookie — skip the check
  if (req.headers.authorization?.startsWith("Bearer ")) return next();

  const sessionData = req.cookies.sessionData
    ? JSON.parse(req.cookies.sessionData)
    : null;
  if (!sessionData) {
    // logger.warn({
    //   message: "No session data",
    //   email: req.user.email,
    //   ip: req.clientIp,
    // });
    return res.status(401).json({ message: "Session expired, please log in" });
  }

  const currentTime = Date.now();
  if (currentTime > sessionData.expiresAt) {
    // logger.warn({
    //   message: "Session expired",
    //   email: req.user.email,
    //   ip: req.clientIp,
    // });
    await User.updateOne(
      { uid: req.user.uid },
      { $unset: { refreshToken: 1 } },
    );
    res.clearCookie("accessToken");
    res.clearCookie("refreshToken");
    res.clearCookie("sessionData");
    return res.status(401).json({ message: "Session expired, please log in" });
  }

  const updatedSessionData = {
    lastActivity: currentTime,
    expiresAt: sessionData.expiresAt,
    ipAddress: req.clientIp || req.socket.remoteAddress,
  };
  res.cookie("sessionData", JSON.stringify(updatedSessionData), {
    httpOnly: true,
    secure: true,
    sameSite: "None",
    maxAge: sessionData.expiresAt - currentTime,
  });

  next();
};

module.exports = { verifyToken, checkSession };
