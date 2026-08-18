const express = require("express");
const router = express.Router();
const { verifyToken } = require("../../middlewares/authMiddleware");
const {
  createOrder,
  getOrders,
  getOrderById,
  getAllOrders,
  verifyOrder,
  updateOrderStatus,
  getVendorOrders,
  resendVerificationCode,
  createInvoiceOrder,
  getEscrowStats,
  subscribeToPlan,
  getOrderByInvoiceId,
} = require("../../controllers/orderController");
const { restrictToRole } = require("../../middlewares/roleMiddleware");
const deviceFingerprintMiddleware = require("../../middlewares/deviceFingerprint");

router.get("/escrow-stats", getEscrowStats);
router.post("/", deviceFingerprintMiddleware, verifyToken, createOrder);
router.get("/", verifyToken, getOrders);
router.get("/vendor", verifyToken, getVendorOrders);
router.post("/subscribe", verifyToken, subscribeToPlan);
router.get("/all", verifyToken, restrictToRole("super-admin"), getAllOrders);
router.post("/invoice-orders", verifyToken, createInvoiceOrder);
router.get("/:id", verifyToken, getOrderById);
router.put("/:orderId/status", verifyToken, updateOrderStatus);
router.post("/verification/:orderId/verify", verifyToken, verifyOrder);
router.post("/resend-code/:orderId", verifyToken, resendVerificationCode);
router.get("/by-invoice/:invoiceId", verifyToken, getOrderByInvoiceId);

module.exports = router;
