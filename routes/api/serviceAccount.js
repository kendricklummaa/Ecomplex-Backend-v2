const express = require("express");
const {
  getServiceAccount,
  manageServiceAccount,
  listServiceAccounts,
} = require("../../controllers/fundingController");
const router = express.Router();
const { verifyToken } = require("../../middlewares/authMiddleware");

router.get("/account", verifyToken, getServiceAccount);
router.get("/list-accounts", verifyToken, listServiceAccounts);
router.post("/new-account", verifyToken, manageServiceAccount);

module.exports = router;
