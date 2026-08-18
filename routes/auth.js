const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const {
  signup,
  googleSignUp,
  login,
  googleLogin,
  refresh,
  logout,
  verifyEmail,
  suspendUser,
  forgotPassword,
  resetPassword,
} = require("../controllers/authController");
const { verifyToken } = require("../middlewares/authMiddleware");
const { restrictToAdmin } = require("../middlewares/roleMiddleware");
const rateLimit = require("express-rate-limit");
const logger = require("../middlewares/logger");
const User = require("../models/User");
const admin = require("../config/firebase");
const { sendSignupVerificationEmail } = require("../utils/nodemailer");

const {
  authClient,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
} = require("../config/firebaseClient");

const loginRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5, // 5 login attempts per minute
  message: { message: "Too many login attempts, try again later" },
});

const signupRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { message: "Too many signup attempts, please try again later" },
});

const refreshRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { message: "Too many refresh attempts, please try again later" },
});

const passwordResetRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  message: { message: "Too many password reset attempts, please try again later" },
});

router.post("/signup", signupRateLimit, signup);
router.post("/google-signup", signupRateLimit, googleSignUp);
router.post("/login", loginRateLimit, login);
router.post("/google-login", googleLogin);
router.post("/refresh", refreshRateLimit, refresh);
router.post("/logout", verifyToken, logout);
router.post("/verify-email", verifyEmail);
router.post("/forgot/password", passwordResetRateLimit, forgotPassword);
router.post("/reset/password", passwordResetRateLimit, resetPassword);
router.post("/suspend-user", verifyToken, restrictToAdmin, suspendUser);
// routes/auth.js
router.post("/telegram/link", verifyToken, async (req, res) => {
  try {
    const { telegram_id, telegram_username } = req.body;

    if (!telegram_id) {
      return res.status(400).json({ error: "telegram_id is required" });
    }

    // FIX: Use uid (Firebase) not _id (MongoDB ObjectId)
    await User.findOneAndUpdate(
      { uid: req.user.uid }, // ← Changed from _id to uid
      {
        telegram_id: String(telegram_id),
        telegram_username: telegram_username || null,
      },
    );

    res.json({ success: true });
  } catch (error) {
    logger.error({ message: "Telegram link error", error: error.message });
    res.status(500).json({ error: "Failed to link Telegram account" });
  }
});

// Telegram mini app login — returns tokens in response body (not cookies)
router.post("/login/telegram", loginRateLimit, async (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "Email and password required" });
  }

  try {
    const normalizedEmail = email.toLowerCase();

    // Find user
    const mongoUser = await User.findOne({ email: normalizedEmail });
    if (!mongoUser) {
      return res.status(404).json({ message: "User not found" });
    }

    let userCredential;
    try {
      userCredential = await signInWithEmailAndPassword(
        authClient,
        normalizedEmail,
        password,
      );
    } catch (error) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    if (mongoUser.status === "suspended") {
      return res.status(403).json({ message: "Account suspended" });
    }

    if (!mongoUser.emailVerified) {
      return res.status(403).json({
        message: "Please verify your email first",
        redirect: "/verify-email",
      });
    }

    // Generate tokens
    const accessToken = jwt.sign(
      { uid: mongoUser.uid },
      process.env.JWT_SECRET,
      { expiresIn: "24h" },
    );
    const refreshToken = jwt.sign(
      { uid: mongoUser.uid },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: "7d" },
    );

    mongoUser.refreshToken = refreshToken;
    mongoUser.lastActive = new Date();
    await mongoUser.save();

    // Return tokens in response body (NOT cookies)
    res.status(200).json({
      message: "Login successful",
      accessToken,
      refreshToken,
      user: {
        _id: mongoUser._id,
        uid: mongoUser.uid,
        email: mongoUser.email,
        firstName: mongoUser.firstName,
        lastName: mongoUser.lastName,
        role: mongoUser.role,
        isAdmin: mongoUser.isAdmin,
        emailVerified: mongoUser.emailVerified,
        phoneNumber: mongoUser.phoneNumber,
        country: mongoUser.country,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Telegram refresh endpoint
router.post("/refresh/telegram", async (req, res, next) => {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    return res.status(401).json({ message: "Refresh token required" });
  }

  try {
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    const user = await User.findOne({ uid: decoded.uid, refreshToken });

    if (!user) {
      return res.status(401).json({ message: "Invalid refresh token" });
    }

    if (user.status === "suspended") {
      return res.status(403).json({ message: "Account suspended" });
    }

    const accessToken = jwt.sign({ uid: user.uid }, process.env.JWT_SECRET, {
      expiresIn: "24h",
    });
    const newRefreshToken = jwt.sign(
      { uid: user.uid },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: "7d" },
    );

    user.refreshToken = newRefreshToken;
    user.lastActive = new Date();
    await user.save();

    res.status(200).json({
      message: "Token refreshed",
      accessToken,
      refreshToken: newRefreshToken,
      user: {
        _id: user._id,
        uid: user.uid,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        isAdmin: user.isAdmin,
        emailVerified: user.emailVerified,
        phoneNumber: user.phoneNumber,
        country: user.country,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Telegram signup — returns tokens in response body
router.post("/signup/telegram", signupRateLimit, async (req, res, next) => {
  const { email, password, country, firstName, lastName, phoneNumber } =
    req.body;

  // Validation (copy from your existing signup controller)
  if (!email || !password || !country) {
    return res
      .status(400)
      .json({ message: "Email, password, and country required" });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ message: "Invalid email format" });
  }

  const passwordRegex =
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
  if (!passwordRegex.test(password)) {
    return res.status(400).json({
      message:
        "Password must include uppercase, lowercase, number, and special character",
    });
  }

  try {
    const normalizedEmail = email.toLowerCase();

    // Check for existing user
    let firebaseUser;
    try {
      firebaseUser = await admin.auth().getUserByEmail(normalizedEmail);
      if (firebaseUser.emailVerified) {
        return res.status(400).json({ message: "Email already registered" });
      }
      await admin.auth().deleteUser(firebaseUser.uid);
    } catch (error) {
      if (error.code !== "auth/user-not-found") throw error;
    }

    const userCredential = await createUserWithEmailAndPassword(
      authClient,
      email,
      password,
    );
    const user = userCredential.user;

    // Create MongoDB user
    const newUser = new User({
      _id: user._id,
      uid: user.uid,
      email: normalizedEmail,
      emailVerified: user.emailVerified,
      firstName: firstName || "",
      lastName: lastName || "",
      role: "buyer",
      isAdmin: false,
      country,
      phoneNumber: phoneNumber || "",
      status: "active",
      lastActive: new Date(),
    });

    await newUser.save();

    // Generate tokens
    const accessToken = jwt.sign({ uid: user.uid }, process.env.JWT_SECRET, {
      expiresIn: "24h",
    });
    const refreshToken = jwt.sign(
      { uid: user.uid },
      process.env.JWT_REFRESH_SECRET,
      { expiresIn: "7d" },
    );

    newUser.refreshToken = refreshToken;
    await newUser.save();

    // Send verification email
    try {
      const verificationLink = await admin
        .auth()
        .generateEmailVerificationLink(email);
      await sendSignupVerificationEmail(normalizedEmail, verificationLink);
    } catch (emailError) {
      await admin.auth().deleteUser(user.uid);
      await User.deleteOne({ email: normalizedEmail });
      return res
        .status(500)
        .json({ message: "Failed to send verification email" });
    }

    // Return tokens in body (not cookies)
    res.status(201).json({
      message: "Signup successful, please verify your email",
      accessToken,
      refreshToken,
      user: {
        uid: newUser.uid,
        email: newUser.email,
        firstName: newUser.firstName,
        lastName: newUser.lastName,
        role: newUser.role,
        country: newUser.country,
        phoneNumber: newUser.phoneNumber,
        emailVerified: false,
      },
      redirect: "/verify-email",
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
