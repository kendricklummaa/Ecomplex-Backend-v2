const express = require("express");
const router = express.Router();
const {
  requestWithdrawal,
  getUserWithdrawals,
} = require("../../controllers/withdrawalController");
const {
  markPaid,
  getAdminSummary,
  getPendingWithdrawals,
  rejectWithdrawal,
  getPlatformWalletSummary,
} = require("../../controllers/adminWithdrawalController");
const { verifyToken } = require("../../middlewares/authMiddleware");
const { restrictToRole } = require("../../middlewares/roleMiddleware");
const deviceFingerprintMiddleware = require("../../middlewares/deviceFingerprint");
const rateLimit = require("express-rate-limit");

const withdrawalRequestRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  message: { message: "Too many withdrawal requests, please try again later" },
});

router.post(
  "/request",
  withdrawalRequestRateLimit,
  deviceFingerprintMiddleware,
  verifyToken,
  requestWithdrawal
);
router.get("/history", verifyToken, getUserWithdrawals);
router.get("/summary", verifyToken, restrictToRole("super-admin"), getAdminSummary);
router.get("/wallet-summary", verifyToken, restrictToRole("super-admin"), getPlatformWalletSummary);
router.get("/pending", verifyToken, restrictToRole("super-admin"), getPendingWithdrawals);
router.post("/reject/:id", verifyToken, restrictToRole("super-admin"), rejectWithdrawal);
router.patch("/:id/pay", verifyToken, restrictToRole("super-admin"), markPaid);

module.exports = router;
