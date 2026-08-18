const admin = require('../config/firebase');
const User = require('../models/User');
const jwt = require('jsonwebtoken');
const { sendSignupVerificationEmail, sendPasswordResetCodeEmail } = require('../utils/nodemailer');
const {
  authClient,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  verifyPasswordResetCode,
  confirmPasswordReset,
} = require('../config/firebaseClient');
const logger = require('../middlewares/logger');
const { getIabTokens } = require('../utils/iabTokenHelper');

const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'None',
  path: '/',
};

const setAuthCookies = (res, { accessToken, refreshToken, totalSessionLimit }) => {
  res.cookie('accessToken', accessToken, {
    ...AUTH_COOKIE_OPTIONS,
    maxAge: totalSessionLimit,
  });

  res.cookie('refreshToken', refreshToken, {
    ...AUTH_COOKIE_OPTIONS,
    maxAge: 3 * 24 * 60 * 60 * 1000,
  });
};

const setSessionDataCookie = (res, req, totalSessionLimit) => {
  res.cookie(
    'sessionData',
    JSON.stringify({
      lastActivity: Date.now(),
      expiresAt: Date.now() + totalSessionLimit,
      ipAddress: req.clientIp || req.socket.remoteAddress,
    }),
    {
      ...AUTH_COOKIE_OPTIONS,
      maxAge: totalSessionLimit,
    },
  );
};

const clearAuthCookies = (res) => {
  const clearOptions = { path: '/', secure: true, sameSite: 'None' };
  res.clearCookie('accessToken', clearOptions);
  res.clearCookie('refreshToken', clearOptions);
  res.clearCookie('sessionData', clearOptions);
};

const checkPhoneUniqueness = async (phoneNumber) => {
  if (!phoneNumber) return; // skip if no phone provided

  const existingUser = await User.findOne({ phoneNumber });
  if (existingUser) {
    throw new Error('Phone number already in use');
  }
};

const signup = async (req, res, next) => {
  const { email, password, country, firstName, lastName, phoneNumber, referralSlug} = req.body;

  // Validate required fields
  if (!email || !password || !country) {
    logger.warn({ message: 'Missing required fields', ip: req.clientIp });
    return res.status(400).json({ message: 'Please provide email, password, and country' });
  }

  // Validate email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    logger.warn({ message: 'Invalid email format', email, ip: req.clientIp });
    return res.status(400).json({ message: 'Please provide a valid email' });
  }

  // Validate password strength
  const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
  if (!passwordRegex.test(password)) {
    logger.warn({ message: 'Weak password', email, ip: req.clientIp });
    return res.status(400).json({
      message: 'Password must include uppercase, lowercase, number, and special character',
    });
  }

  // Validate phone number format 
  const phoneRegex = /^(?:\+234|0)(?:70|80|81|90|91)\d{8}$/;
  if (phoneNumber && !phoneRegex.test(phoneNumber)) {
    logger.warn({ message: 'Invalid phone number format', email, ip: req.clientIp });
    return res.status(400).json({ message: 'Please provide a valid phone number' });
  }

  if (phoneNumber) {
  try {
    await checkPhoneUniqueness(phoneNumber);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

//   if (phoneNumber) {
//   await checkPhoneUniqueness(phoneNumber);
// }

  try {
    const normalizedEmail = email.toLowerCase();
    let firebaseUser;
    let mongoUser = await User.findOne({ email: normalizedEmail });

    // Check for existing user
    try {
      firebaseUser = await admin.auth().getUserByEmail(normalizedEmail);
      if (firebaseUser.emailVerified || (mongoUser && mongoUser.emailVerified)) {
        logger.warn({ message: 'Email already registered', email: normalizedEmail, ip: req.clientIp });
        return res.status(400).json({ message: 'Email already registered' });
      }
      await admin.auth().deleteUser(firebaseUser.uid);
      logger.info({ message: 'Deleted unverified Firebase user', email: normalizedEmail, ip: req.clientIp });
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }

    if (mongoUser && !mongoUser.emailVerified) {
      await User.deleteOne({ email: normalizedEmail });
      logger.info({ message: 'Deleted unverified MongoDB user', email: normalizedEmail, ip: req.clientIp });
    }

    // Create Firebase user
    const userCredential = await createUserWithEmailAndPassword(authClient, email, password);
    const user = userCredential.user;


    // REFERAL SYSTEM before newUser.save():
    let referralPartnerId = null;
    if (referralSlug) {
      const ReferralPartner = require('../models/ReferralPartner');
      const partner = await ReferralPartner.findOne({ slug: referralSlug.toLowerCase(), isActive: true });
      if (partner) {
        referralPartnerId = partner._id;
        // Increment member count
        await ReferralPartner.findByIdAndUpdate(partner._id, { $inc: { totalMembers: 1 } });
      }
    }

    // Create MongoDB user
    const newUser = new User({
      uid: user.uid,
      email: normalizedEmail,
      emailVerified: user.emailVerified,
      firstName: firstName || '',
      lastName: lastName || '',
      role: 'buyer',
      isAdmin: false,
      permissions: [],
      country,
      phoneNumber: phoneNumber || '', 
      status: 'active',
      lastActive: new Date(),
      subscriptionPlan: null,           
      subscriptionExpiresAt: null,
      referralSlug: referralSlug || null,
      referralPartnerId,
    });

    try {
      await newUser.save();
      logger.info({ message: 'User signup successful', email: normalizedEmail, uid: user.uid, ip: req.clientIp });

      // Generate tokens
      const accessToken = jwt.sign({ uid: user.uid }, process.env.JWT_SECRET, { expiresIn: '24h' });
      const refreshToken = jwt.sign({ uid: user.uid }, process.env.JWT_REFRESH_SECRET, { expiresIn: '3d' });
      newUser.refreshToken = refreshToken;
      await newUser.save();

      // Set cookies
      const totalSessionLimit = 24 * 60 * 60 * 1000;
      setAuthCookies(res, { accessToken, refreshToken, totalSessionLimit });
      setSessionDataCookie(res, req, totalSessionLimit);

      // Send email verification
      try {
        const verificationLink = await admin.auth().generateEmailVerificationLink(email, 
          // {
          //  url: `${process.env.FRONTEND_URL}/verify-email`,
        // }
        );
        await sendSignupVerificationEmail(normalizedEmail, verificationLink);
      } catch (emailError) {
        await admin.auth().deleteUser(user.uid);
        await User.deleteOne({ email: normalizedEmail });
        logger.error({ message: 'Failed to send email verification', email: normalizedEmail, error: emailError.message, ip: req.clientIp });
        return res.status(500).json({ message: 'Failed to send verification email' });
      }

      res.status(201).json({
        message: 'Signup successful, please verify your email',
        user: {
          uid: newUser.uid,
          email: newUser.email,
          country: newUser.country,
          phoneNumber: newUser.phoneNumber, // Include phoneNumber in response
          emailVerified: false,
          subscriptionPlan: newUser.subscriptionPlan,
         subscriptionExpiresAt: newUser.subscriptionExpiresAt,
        },
        redirect: '/verify-email',
      });
    } catch (mongoError) {
      await admin.auth().deleteUser(user.uid);
      logger.error({ message: 'Failed to save user in MongoDB', email: normalizedEmail, error: mongoError.message, ip: req.clientIp });
      return res.status(500).json({ message: 'Signup failed, please try again' });
    }
  } catch (error) {
    next(error);
  }
};

const googleSignUp = async (req, res, next) => {
  const { idToken, country, firstName, lastName, referralSlug } = req.body;

  if (!idToken || !country) {
    logger.warn({ message: 'Missing ID token or country', ip: req.clientIp });
    return res.status(400).json({ message: 'Google ID token and country required' });
  }

  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    const { uid, email } = decodedToken;
    if (!email) {
      logger.warn({ message: 'No email provided by Google', uid, ip: req.clientIp });
      return res.status(400).json({ message: 'Email not provided by Google' });
    }

    const normalizedEmail = email.toLowerCase();
    let firebaseUser;
    let mongoUser = await User.findOne({ email: normalizedEmail });

    try {
      firebaseUser = await admin.auth().getUserByEmail(normalizedEmail);
      if (firebaseUser.emailVerified || (mongoUser && mongoUser.emailVerified)) {
        logger.warn({ message: 'Email already registered', email: normalizedEmail, ip: req.clientIp });
        return res.status(400).json({ message: 'Email already registered' });
      }
      await admin.auth().deleteUser(firebaseUser.uid);
      logger.info({ message: 'Deleted unverified Firebase user', email: normalizedEmail, ip: req.clientIp });
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }

    if (mongoUser && !mongoUser.emailVerified) {
      await User.deleteOne({ email: normalizedEmail });
      logger.info({ message: 'Deleted unverified MongoDB user', email: normalizedEmail, ip: req.clientIp });
    }

    // REFERAL SYSTEM, before newUser.save():
    let referralPartnerId = null;
    if (referralSlug) {
      const ReferralPartner = require('../models/ReferralPartner');
      const partner = await ReferralPartner.findOne({ slug: referralSlug.toLowerCase(), isActive: true });
      if (partner) {
        referralPartnerId = partner._id;
        // Increment member count
        await ReferralPartner.findByIdAndUpdate(partner._id, { $inc: { totalMembers: 1 } });
      }
    }

    const newUser = new User({
      uid,
      email: normalizedEmail,
      emailVerified: true,
      firstName: firstName || decodedToken.name?.split(' ')[0] || '',
      lastName: lastName || decodedToken.name?.split(' ')[1] || '',
      role: 'buyer',
      isAdmin: false,
      permissions: [],
      country,
      status: 'active',
      lastActive: new Date(),
      subscriptionPlan: null,           
      subscriptionExpiresAt: null,
      referralSlug: referralSlug || null,
      referralPartnerId,
    });

    try {
      await newUser.save();
      logger.info({ message: 'Google signup successful', uid, email: normalizedEmail, ip: req.clientIp });

      // create signup bonus
      // try {
      //   const { creditSignupBonus } = require('../utils/creditSignupBonus');
      //   await creditSignupBonus(newUser._id);
      // } catch (err) {
      //   logger.warn({ message: 'Signup bonus credit failed (Google signup)', error: err.message });
      // }

      const accessToken = jwt.sign({ uid: newUser.uid }, process.env.JWT_SECRET, { expiresIn: '24h' });
      const refreshToken = jwt.sign({ uid: newUser.uid }, process.env.JWT_REFRESH_SECRET, { expiresIn: '3d' });
      newUser.refreshToken = refreshToken;
      await newUser.save();

      const totalSessionLimit = 24 * 60 * 60 * 1000;
      setAuthCookies(res, { accessToken, refreshToken, totalSessionLimit });
      setSessionDataCookie(res, req, totalSessionLimit);

      const iabTokens = getIabTokens(req, { accessToken, refreshToken });
      res.status(201).json({
        message: 'Google signup successful',
        user: { uid: newUser.uid, email: newUser.email, country: newUser.country, emailVerified: true, subscriptionPlan: newUser.subscriptionPlan, subscriptionExpiresAt: newUser.subscriptionExpiresAt,  isNewUser: newUser.isNewUser, },
        redirect: '/',
         ...iabTokens,
      });
    } catch (mongoError) {
      await admin.auth().deleteUser(uid);
      logger.error({ message: 'Failed to save user in MongoDB', email: normalizedEmail, error: mongoError.message, ip: req.clientIp });
      return res.status(500).json({ message: 'Signup failed, please try again' });
    }
  } catch (error) {
    next(error);
  }
};

const login = async (req, res, next) => {
  const { email, password } = req.body;
  const maxAttempts = 5;
  const lockoutDurationMs = 60 * 60 * 1000;

  if (!email || !password) {
    logger.warn({ message: 'Missing email or password', ip: req.clientIp });
    return res.status(400).json({ message: 'Please provide email and password' });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    logger.warn({ message: 'Invalid email format', email, ip: req.clientIp });
    return res.status(400).json({ message: 'Please provide a valid email' });
  }

  const normalizedEmail = email.toLowerCase();
  try {
    let user = (await User.findOne({ email: normalizedEmail })) || {
      email: normalizedEmail,
      failed_attempts: 0,
      last_attempt_timestamp: null,
      lockout_until: null,
    };

    const now = new Date();
    if (user.lockout_until && new Date(user.lockout_until) > now) {
      const remainingMin = Math.ceil((new Date(user.lockout_until) - now) / (60 * 1000));
      return res.status(429).json({ message: `Too many attempts, try again in ${remainingMin} minutes` });
    }

    let firebaseUser;
    try {
      firebaseUser = await admin.auth().getUserByEmail(normalizedEmail);
      const mongoUser = await User.findOne({ uid: firebaseUser.uid });
      if (!mongoUser) {
        logger.warn({ message: 'User not found in MongoDB', email: normalizedEmail, uid: firebaseUser.uid, ip: req.clientIp });
        return res.status(404).json({ message: 'User not found, please sign up', redirect: '/signup' });
      }
      user = mongoUser;
    } catch (error) {
      if (error.code === 'auth/user-not-found') {
        logger.warn({ message: 'User not found in Firebase', email: normalizedEmail, ip: req.clientIp });
        return res.status(404).json({ message: 'User not found, please sign up', redirect: '/signup' });
      }
      throw error;
    }

    let userCredential;
    try {
      userCredential = await signInWithEmailAndPassword(authClient, normalizedEmail, password);
      await User.updateOne(
        { email: normalizedEmail },
        { $set: { failed_attempts: 0, last_attempt_timestamp: null, lockout_until: null } }
      );
    } catch (error) {
      const newAttempts = (user.failed_attempts || 0) + 1;
      const updateData = {
        email: normalizedEmail,
        failed_attempts: newAttempts,
        last_attempt_timestamp: now,
        lockout_until: newAttempts >= maxAttempts ? new Date(now.getTime() + lockoutDurationMs) : null,
      };
      await User.updateOne({ email: normalizedEmail }, { $set: updateData }, { upsert: true });
      if (newAttempts >= maxAttempts) {
        return res.status(429).json({ message: 'Too many attempts, try again in 60 minutes' });
      }
      return res.status(401).json({ message: `Invalid email or password, ${maxAttempts - newAttempts} attempts remaining` });
    }

    const mongoUser = await User.findOne({ uid: userCredential.user.uid });
    if (mongoUser.status === 'suspended') {
      logger.warn({ message: 'Account suspended', email: normalizedEmail, uid: mongoUser.uid, ip: req.clientIp });
      return res.status(403).json({ message: 'Account suspended, contact support' });
    }

    if (firebaseUser.emailVerified !== mongoUser.emailVerified) {
  mongoUser.emailVerified = firebaseUser.emailVerified;
  await mongoUser.save();

  // Credit signup bonus the moment email verification is detected
  // if (firebaseUser.emailVerified) {
  //   const { creditSignupBonus } = require('../utils/creditSignupBonus');
  //   creditSignupBonus(mongoUser._id).catch((err) =>
  //     logger.warn({ message: 'Signup bonus credit failed', error: err.message, uid: mongoUser.uid })
  //   );
  // }
}
    

    if (!mongoUser.emailVerified) {
      try {
        const verificationLink = await admin.auth().generateEmailVerificationLink(normalizedEmail, {
          url: `${process.env.FRONTEND_URL}/verify-email`,
        });
        await sendSignupVerificationEmail(normalizedEmail, verificationLink);
        return res.status(403).json({ message: 'Please verify your email, check your inbox', redirect: '/verify-email' });
      } catch (emailError) {
        logger.warn({ message: 'Failed to resend email verification', email: normalizedEmail, error: emailError.message, ip: req.clientIp });
      }
    }

    // Flip isNewUser flag — do this once, non-blocking
    if (mongoUser.isNewUser) {
      // Don't await — fire and forget, not critical path
      User.findByIdAndUpdate(mongoUser._id, { isNewUser: false }).catch(() => {});
    }


    const accessToken = jwt.sign({ uid: mongoUser.uid }, process.env.JWT_SECRET, { expiresIn: '24h' });
    const refreshToken = jwt.sign({ uid: mongoUser.uid }, process.env.JWT_REFRESH_SECRET, { expiresIn: '3d' });
    mongoUser.refreshToken = refreshToken;
    mongoUser.lastActive = new Date();
    await mongoUser.save();

    const totalSessionLimit = 24 * 60 * 60 * 1000;
    setAuthCookies(res, { accessToken, refreshToken, totalSessionLimit });
    setSessionDataCookie(res, req, totalSessionLimit);

    const iabTokens = getIabTokens(req, { accessToken, refreshToken });
    res.status(200).json({
      message: 'Login successful',
      redirect: '/',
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
        lastActive: mongoUser.lastActive.toISOString(),
        country: mongoUser.country,
       subscriptionPlan: mongoUser.subscriptionPlan,
        subscriptionExpiresAt: mongoUser.subscriptionExpiresAt,
        isNewUser: mongoUser.isNewUser,
      },
      ...iabTokens,
    });
  } catch (error) {
    next(error);
  }
};

const googleLogin = async (req, res, next) => {
  const { idToken } = req.body;

  if (!idToken) {
    logger.warn({ message: 'Missing ID token', ip: req.clientIp });
    return res.status(400).json({ message: 'Google ID token required' });
  }

  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    const firebaseUser = await admin.auth().getUser(decodedToken.uid);
    const normalizedEmail = firebaseUser.email.toLowerCase();
    let mongoUser = await User.findOne({ uid: firebaseUser.uid });

    if (!mongoUser && firebaseUser.emailVerified) {
      mongoUser = new User({
        uid: firebaseUser.uid,
        email: normalizedEmail,
        emailVerified: true,
        firstName: decodedToken.name?.split(' ')[0] || '',
        lastName: decodedToken.name?.split(' ')[1] || '',
        role: 'buyer',
        isAdmin: false,
        permissions: [],
        country: 'NG',
        status: 'active',
        lastActive: new Date(),
         subscriptionPlan: null,
        subscriptionExpiresAt: null,
      });
      await mongoUser.save();
      logger.info({ message: 'Created MongoDB user during Google login', uid: firebaseUser.uid, email: normalizedEmail, ip: req.clientIp });
    } else if (!mongoUser) {
      logger.warn({ message: 'User not found in MongoDB', email: normalizedEmail, uid: firebaseUser.uid, ip: req.clientIp });
      return res.status(404).json({ message: 'User not found, please sign up', redirect: '/signup' });
    }

    if (mongoUser.status === 'suspended') {
      logger.warn({ message: 'Account suspended', email: normalizedEmail, uid: firebaseUser.uid, ip: req.clientIp });
      return res.status(403).json({ message: 'Account suspended, contact support' });
    }

    // Credit signup bonus for Google users (email always verified, check flag directly)
// if (!mongoUser.signupBonusCredited) {
//   const { creditSignupBonus } = require('../utils/creditSignupBonus');
//   creditSignupBonus(mongoUser._id).catch((err) =>
//     logger.warn({ message: 'Signup bonus credit failed (Google login)', error: err.message, uid: mongoUser.uid })
//   );
// }

    // Flip isNewUser flag
    if (mongoUser.isNewUser) {
      User.findByIdAndUpdate(mongoUser._id, { isNewUser: false }).catch(() => {});
    }


    const accessToken = jwt.sign({ uid: mongoUser.uid }, process.env.JWT_SECRET, { expiresIn: '24h' });
    const refreshToken = jwt.sign({ uid: mongoUser.uid }, process.env.JWT_REFRESH_SECRET, { expiresIn: '3d' });
    mongoUser.refreshToken = refreshToken;
    mongoUser.lastActive = new Date();
    await mongoUser.save();

    const totalSessionLimit = 24 * 60 * 60 * 1000;
    setAuthCookies(res, { accessToken, refreshToken, totalSessionLimit });
    setSessionDataCookie(res, req, totalSessionLimit);

    const iabTokens = getIabTokens(req, { accessToken, refreshToken });
    res.status(200).json({
      message: 'Google login successful',
      redirect: '/',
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
        lastActive: mongoUser.lastActive.toISOString(),
        country: mongoUser.country,
        subscriptionPlan: mongoUser.subscriptionPlan,
      subscriptionExpiresAt: mongoUser.subscriptionExpiresAt,
      isNewUser: mongoUser.isNewUser,
      },
      ...iabTokens,
    });
  } catch (error) {
    next(error);
  }
};

const refresh = async (req, res, next) => {
  // const refreshToken = req.cookies.refreshToken;

  const refreshToken = req.cookies.refreshToken 
    || req.body.refreshToken 
    || null;

  if (!refreshToken) {
    return res.status(401).json({ message: 'Session expired, please log in' });
  }

  try {
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    const user = await User.findOne({ uid: decoded.uid, refreshToken });
    if (!user) {
      // logger.warn({ message: 'Invalid refresh token or user not found', uid: decoded.uid, ip: req.clientIp });
      return res.status(401).json({ message: 'Session expired, please log in' });
    }
    if (user.status === 'suspended') {
      logger.warn({ message: 'Account suspended', uid: decoded.uid, ip: req.clientIp });
      return res.status(403).json({ message: 'Account suspended, contact support' });
    }

    const accessToken = jwt.sign({ uid: user.uid }, process.env.JWT_SECRET, { expiresIn: '24h' });
    const newRefreshToken = jwt.sign({ uid: user.uid }, process.env.JWT_REFRESH_SECRET, { expiresIn: '3d' });
    user.refreshToken = newRefreshToken;
    user.lastActive = new Date();
    await user.save();

    const totalSessionLimit = 24 * 60 * 60 * 1000;
    res.cookie('accessToken', accessToken, {
        httpOnly: true,
        secure: true,
        sameSite: "None",
      maxAge: totalSessionLimit,
    });
    res.cookie('refreshToken', newRefreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: "None",
      maxAge: 3 * 24 * 60 * 60 * 1000,
    });
    res.cookie('sessionData', JSON.stringify({
      lastActivity: Date.now(),
      expiresAt: Date.now() + totalSessionLimit,
      ipAddress: req.clientIp || req.socket.remoteAddress,
    }), {
        httpOnly: true,
        secure: true,
        sameSite: "None",
      maxAge: totalSessionLimit,
    });

    const iabTokens = getIabTokens(req, { accessToken, refreshToken: newRefreshToken });
    res.status(200).json({
      message: 'Token refreshed',
      user: {
         _id: user._id,
        uid: user.uid,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role, // Ensure role is included
        isAdmin: user.isAdmin,
        emailVerified: user.emailVerified,
        phoneNumber: user.phoneNumber,
        lastActive: user.lastActive.toISOString(),
        country: user.country,
        subscriptionPlan: user.subscriptionPlan,
      subscriptionExpiresAt: user.subscriptionExpiresAt,
       isNewUser: user.isNewUser,
      },
      ...iabTokens,
    });
  } catch (error) {
    next(error);
  }
};

const logout = async (req, res, next) => {
  const refreshToken = req.cookies.refreshToken;
  if (refreshToken) {
    try {
      const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
      await User.updateOne({ uid: decoded.uid }, { $unset: { refreshToken: 1 } });
      logger.info({ message: 'Logout successful', uid: decoded.uid, ip: req.clientIp });
    } catch (error) {
      logger.warn({ message: 'Invalid refresh token during logout', error: error.message, ip: req.clientIp });
    }
  }

  clearAuthCookies(res);
  res.status(200).json({ message: 'Logout successful', redirect: '/' });
};

const verifyEmail = async (req, res, next) => {
  const { oobCode } = req.body;

  if (!oobCode) {
    logger.warn({ message: 'Missing verification code', ip: req.clientIp });
    return res.status(400).json({ message: 'Verification code required' });
  }

  try {
    const email = await admin.auth().verifyEmailVerificationCode(oobCode);
    const normalizedEmail = email.toLowerCase();
    const firebaseUser = await admin.auth().getUserByEmail(normalizedEmail);
    await admin.auth().updateUser(firebaseUser.uid, { emailVerified: true });
    const user = await User.findOneAndUpdate(
      { uid: firebaseUser.uid },
      { $set: { emailVerified: true } },
      { new: true }
    );

    if (!user) {
      logger.warn({ message: 'User not found in MongoDB', email: normalizedEmail, ip: req.clientIp });
      return res.status(404).json({ message: 'User not found' });
    }

    logger.info({ message: 'Email verified', email: normalizedEmail, uid: user.uid, ip: req.clientIp });
    res.status(200).json({ message: 'Email verified successfully', redirect: '/' });
  } catch (error) {
    next(error);
  }
};

const suspendUser = async (req, res, next) => {
  const { uid } = req.body;

  if (!uid) {
    logger.warn({ message: 'Missing user UID', ip: req.clientIp });
    return res.status(400).json({ message: 'User UID required' });
  }

  try {
    const user = await User.findOneAndUpdate(
      { uid, role: { $ne: 'super-admin' } },
      { $set: { status: 'suspended' } },
      { new: true }
    );
    if (!user) {
      logger.warn({ message: 'User not found or cannot suspend super-admin', uid, ip: req.clientIp });
      return res.status(404).json({ message: 'User not found or cannot suspend super-admin' });
    }

    logger.info({ message: 'User suspended', uid, email: user.email, ip: req.clientIp });
    res.status(200).json({ message: 'User suspended successfully' });
  } catch (error) {
    next(error);
  }
};

const forgotPassword = async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ message: "Email is required." });
  }

  try {
    // Generate password reset link with Firebase Admin SDK to extract oobCode
    const link = await admin.auth().generatePasswordResetLink(email, {
      url: `${process.env.FRONTEND_URL}/settings`,
      handleCodeInApp: true,
    });

    // Extract oobCode from the link
    const url = new URL(link);
    const oobCode = url.searchParams.get("oobCode");
    if (!oobCode) {
      throw new Error("Failed to extract oobCode from reset link");
    }

    // Send custom email with oobCode
    await sendPasswordResetCodeEmail(email, "User", "", oobCode);

    res.status(200).json({
      message:
        "Password reset code sent successfully. Please check your inbox.",
    });
  } catch (error) {
    logger.error(`Error in forgotPassword for ${email}: ${error.message}`);
    res.status(500).json({
      message: "Error sending password reset code.",
    });
  }
};

const resetPassword = async (req, res) => {
  const { oobCode, newPassword } = req.body;

  if (!oobCode || !newPassword) {
    return res
      .status(400)
      .json({ message: "Reset code and new password are required." });
  }

  try {
    // Verify the reset code (oobCode)
    const email = await verifyPasswordResetCode(authClient, oobCode);

    // Confirm the password reset
    await confirmPasswordReset(authClient, oobCode, newPassword);

    res.status(200).json({
      message:
        "Password reset successfully. You can now log in with your new password.",
    });
  } catch (error) {
    logger.error(`Error in resetPassword: ${error.message}`);
    res.status(500).json({
      message: "Error resetting password.",
    });
  }
};

module.exports = {
  signup,
  googleSignUp,
  login,
  googleLogin,
  refresh,
  logout,
  verifyEmail,
  suspendUser,
  forgotPassword,
  resetPassword
};
