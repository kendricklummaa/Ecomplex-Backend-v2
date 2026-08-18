
const express = require("express");
const router = express.Router();
const FraudRisk = require("../../models/FraudRisk");
const User = require("../../models/User");
const Transaction = require("../../models/Transaction");
const Withdrawal = require("../../models/Withdrawal");
const logger = require("../../middlewares/logger");
const { verifyToken } = require("../../middlewares/authMiddleware");

// Human-readable flag labels and colors
const flagLabels = {
  new_user_high_funding: "New User High Funding",
  high_velocity_funding: "High Velocity Funding",
  shared_device: "Shared Device",
  email_based_funding: "Email Funding",
  rapid_funding_after_signup: "Rapid Funding After Signup",
};

const flagColors = {
  high_velocity_funding: "#ef4444", // red
  shared_device: "#f97316", // orange
  new_user_high_funding: "#eab308", // yellow
  email_based_funding: "#3b82f6", // blue
  rapid_funding_after_signup: "#8b5cf6", // purple
};

// Middleware: Super-admin only
const requireSuperAdmin = async (req, res, next) => {
  if (req.user.role !== "super-admin") {
    return res.status(403).json({ message: "Super admin access required" });
  }
  next();
};

router.use(verifyToken, requireSuperAdmin);

// GET: Dashboard overview + high-risk users
router.get("/dashboard", async (req, res) => {
  try {
    const highRiskCount = await FraudRisk.countDocuments({
      riskScore: { $gte: 60 },
    });
    const flaggedCount = await FraudRisk.countDocuments({ flags: { $ne: [] } });
    const suspendedCount = await User.countDocuments({ status: "suspended" });
    const recentFunding = await Transaction.aggregate([
      {
        $match: {
          type: "deposit",
          createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
      },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);

    res.json({
      stats: {
        highRiskUsers: highRiskCount,
        flaggedUsers: flaggedCount,
        suspendedUsers: suspendedCount,
        fundingLast24h: recentFunding[0]?.total || 0,
      },
    });
  } catch (err) {
    logger.error("Fraud dashboard error", err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET: List all risky users with details
router.get("/users", async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      minScore = 50,
      flaggedOnly = false,
    } = req.query;

    const query = {};
    if (minScore) query.riskScore = { $gte: Number(minScore) };
    if (flaggedOnly === "true") query.flags = { $ne: [] };

    const risks = await FraudRisk.find(query)
      .populate({
        path: "userId",
        select: "uid email phoneNumber country createdAt status role",
      })
      .sort({ riskScore: -1, updatedAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .lean();

    const total = await FraudRisk.countDocuments(query);

    const enriched = risks.map((risk) => {
      const user = risk.userId;
      const accountAgeDays = user
        ? Math.floor((Date.now() - user.createdAt) / 86400000)
        : 0;

      return {
        _id: risk._id,
        user: user
          ? {
              _id: user._id,
              uid: user.uid,
              email: user.email,
              phoneNumber: user.phoneNumber || "Not provided",
              country: user.country,
              role: user.role,
              status: user.status,
              createdAt: user.createdAt,
              accountAgeDays,
            }
          : null,
        fraud: {
          riskScore: risk.riskScore,
          flags: risk.flags,
          lastFlaggedAt: risk.lastFlaggedAt,
          deviceCount: risk.metadata.deviceCount || 1,
          ipCount: risk.metadata.ipCount || 1,
          totalFunded: risk.metadata.totalFunded || 0,
          fundingVelocity: risk.metadata.fundingVelocity || 0,
        },
      };
    });

    res.json({
      users: enriched,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    logger.error("Fraud users list error", err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET: Detailed view of one user’s fraud profile
router.get("/user/:userId", async (req, res) => {
  try {
    const { userId } = req.params;

    const risk = await FraudRisk.findOne({ userId }).lean();
    const user = await User.findById(userId).select(
      "uid email phoneNumber country createdAt status role"
    );
    const recentDeposits = await Transaction.find({
      userId,
      type: "deposit",
      createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    const pendingWithdrawals = await Withdrawal.find({
      userId,
      status: "pending",
    }).lean();

    if (!user) return res.status(404).json({ message: "User not found" });

    res.json({
      user: {
        _id: user._id,
        uid: user.uid,
        email: user.email,
        phoneNumber: user.phoneNumber || "Not provided",
        country: user.country,
        role: user.role,
        status: user.status,
        createdAt: user.createdAt,
        accountAgeDays: Math.floor((Date.now() - user.createdAt) / 86400000),
      },
      fraudRisk: risk || { riskScore: 0, flags: [], metadata: {} },
      recentDeposits,
      pendingWithdrawals,
    });
  } catch (err) {
    logger.error("Fraud user detail error", err);
    res.status(500).json({ message: "Server error" });
  }
});

// POST: Manually suspend/unsuspend user
router.post("/action/suspend", async (req, res) => {
  const { userId, suspend = true, note } = req.body;

  try {
    const update = suspend ? { status: "suspended" } : { status: "active" };
    const user = await User.findByIdAndUpdate(userId, update, { new: true });

    if (!user) return res.status(404).json({ message: "User not found" });

    logger.warn(
      `SUPER ADMIN ${suspend ? "SUSPENDED" : "UNSUSPENDED"} user ${
        user.email
      } (${userId}) ${note ? "| Note: " + note : ""}`
    );

    res.json({
      message: suspend ? "User suspended" : "User unsuspended",
      user,
    });
  } catch (err) {
    logger.error("Suspend action error", err);
    res.status(500).json({ message: "Server error" });
  }
});

// POST: Clear fraud flags and optionally unsuspend
router.post("/action/clear-flags", async (req, res) => {
  const { userId, keepSuspended = false } = req.body;

  if (!userId) {
    return res.status(400).json({ message: "userId is required" });
  }

  try {
    // Clear fraud data
    const clearedRisk = await FraudRisk.findOneAndUpdate(
      { userId },
      {
        $set: {
          riskScore: 0,
          flags: [],
          lastFlaggedAt: null,
          metadata: {}, // fully reset metadata
        },
      },
      { new: true }
    );

    // Get current user status
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    let unsuspended = false;
    if (user.status === "suspended" && !keepSuspended) {
      user.status = "active";
      await user.save();
      unsuspended = true;
    }

    logger.info(
      `SUPER ADMIN cleared fraud flags for user ${user.email} (${userId})${
        unsuspended ? " | Auto-unsuspended" : ""
      }${keepSuspended ? " | Kept suspended" : ""}`
    );

    res.json({
      message: "Fraud flags cleared",
      unsuspended,
      userStatus: user.status,
    });
  } catch (err) {
    logger.error("Clear flags error", err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET: Users sharing fingerprint with suspended accounts
router.get("/shared-fingerprint-alerts", async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;

    // Step 1: Get all fingerprints (lastDevice) from suspended users who have fraud risk data
    const suspendedRisks = await FraudRisk.find({
      "metadata.lastDevice": { $exists: true, $ne: null },
    })
      .populate({
        path: "userId",
        match: { status: "suspended" }, // only suspended users
        select: "_id",
      })
      .lean();

    // Extract fingerprints from suspended users
    const suspendedFingerprints = suspendedRisks
      .filter((r) => r.userId) // only if user is actually suspended
      .map((r) => r.metadata.lastDevice)
      .filter(Boolean);

    if (suspendedFingerprints.length === 0) {
      return res.json({
        alerts: [],
        total: 0,
        message: "No suspended users with device fingerprints found",
      });
    }

    // Step 2: Find active users using the same fingerprints
    const matchingRisks = await FraudRisk.find({
      "metadata.lastDevice": { $in: suspendedFingerprints },
    })
      .populate({
        path: "userId",
        select: "uid email phoneNumber country createdAt status role",
      })
      .lean();

    // Filter out suspended users and duplicates
    const alerts = matchingRisks
      .filter((risk) => risk.userId && risk.userId.status !== "suspended")
      .map((risk) => {
        const user = risk.userId;
        const accountAgeDays = Math.floor(
          (Date.now() - user.createdAt) / 86400000
        );

        // Find which suspended fingerprint it matches (for context)
        const matchedSuspendedFingerprint = risk.metadata.lastDevice;

        return {
          _id: risk._id,
          user: {
            _id: user._id,
            uid: user.uid,
            email: user.email,
            phoneNumber: user.phoneNumber || "Not provided",
            country: user.country,
            role: user.role,
            status: user.status,
            createdAt: user.createdAt,
            accountAgeDays,
          },
          fraud: {
            riskScore: risk.riskScore,
            flags: risk.flags,
            deviceFingerprint: risk.metadata.lastDevice,
            matchedSuspendedFingerprint,
            deviceCount: risk.metadata.deviceCount || 1,
            ipCount: risk.metadata.ipCount || 1,
          },
          alertReason: "Shares device fingerprint with suspended account(s)",
        };
      });

    // Remove duplicates by userId
    const uniqueAlerts = Array.from(
      new Map(alerts.map((a) => [a.user._id, a])).values()
    );

    // Pagination
    const start = (page - 1) * limit;
    const paginated = uniqueAlerts.slice(start, start + limit);

    res.json({
      alerts: paginated,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total: uniqueAlerts.length,
        pages: Math.ceil(uniqueAlerts.length / limit),
      },
    });
  } catch (err) {
    logger.error("Shared fingerprint alerts error", err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET: Daily funding and high-risk trend for last 7 days
router.get("/trend/daily", async (req, res) => {
  try {
    const days = 7;
    const endDate = new Date();
    endDate.setHours(23, 59, 59, 999); // End of today
    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - days + 1);
    startDate.setHours(0, 0, 0, 0); // Start of 7 days ago

    // Aggregate daily funding (deposits)
    const dailyFunding = await Transaction.aggregate([
      {
        $match: {
          type: "deposit",
          status: "completed",
          createdAt: { $gte: startDate, $lte: endDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
          },
          totalFunding: { $sum: "$amount" },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Aggregate daily high-risk users (new fraudRisk entries with riskScore >= 60)
    const dailyHighRisk = await FraudRisk.aggregate([
      {
        $match: {
          riskScore: { $gte: 60 },
          createdAt: { $gte: startDate, $lte: endDate },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
          },
          highRiskCount: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Generate last 7 days array
    const trendData = [];
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(endDate);
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().slice(0, 10);
      const dayName = dayNames[date.getDay()];

      const fundingEntry = dailyFunding.find((d) => d._id === dateStr);
      const riskEntry = dailyHighRisk.find((d) => d._id === dateStr);

      trendData.push({
        name: dayName,
        date: dateStr,
        funding: fundingEntry?.totalFunding || 0,
        highRisk: riskEntry?.highRiskCount || 0,
      });
    }

    // Reverse to chronological order (oldest first)
    trendData.reverse();

    res.json({
      trend: trendData,
      period: {
        from: startDate.toISOString().split("T")[0],
        to: endDate.toISOString().split("T")[0],
      },
    });
  } catch (err) {
    logger.error("Daily trend error", err);
    res.status(500).json({ message: "Failed to fetch trend data" });
  }
});

// GET: Current breakdown of active fraud flags
router.get("/flags/breakdown", async (req, res) => {
  try {
    const breakdown = await FraudRisk.aggregate([
      { $match: { flags: { $exists: true, $ne: [] } } },
      { $unwind: "$flags" },
      {
        $group: {
          _id: "$flags",
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
    ]);

    const totalFlags = breakdown.reduce((sum, item) => sum + item.count, 0);

    const data = breakdown.map((item) => {
      const key = item._id;
      const percentage =
        totalFlags > 0 ? Math.round((item.count / totalFlags) * 100) : 0;

      return {
        name: flagLabels[key] || key.replace(/_/g, " "),
        value: percentage,
        count: item.count,
        color: flagColors[key] || "#6b7280", // gray fallback
      };
    });

    // Sort by count descending
    data.sort((a, b) => b.count - a.count);

    res.json({
      breakdown: data,
      totalFlaggedUsers: await FraudRisk.countDocuments({ flags: { $ne: [] } }),
      totalFlags,
    });
  } catch (err) {
    logger.error("Flag breakdown error", err);
    res.status(500).json({ message: "Failed to fetch flag breakdown" });
  }
});

module.exports = router;
