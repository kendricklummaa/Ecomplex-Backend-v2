const express = require("express");
const router = express.Router();
const {
  verifyBankAccount,
  verifyAccountLimiter,
  getBanks,
} = require("../../controllers/nubapiController");

// Apply rate limiter middleware
router.get("/verify", verifyAccountLimiter, verifyBankAccount);

router.get("/banks", getBanks);

module.exports = router;
