const express = require("express");
const {
  handleBillstackWebhook,
  emailInBound,
} = require("../../../controllers/webhook");

const router = express.Router();

// Billstack webhook
router.post("/billstack", handleBillstackWebhook);

// Moniepoint inbound email webhook
router.post("/inbound-email", emailInBound);

module.exports = router;
