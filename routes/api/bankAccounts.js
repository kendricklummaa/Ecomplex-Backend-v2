const express = require("express");
const {
  getSavedBankAccounts,
  saveBankAccount,
  setDefaultBankAccount,
  deleteBankAccount,
} = require("../../controllers/bankAccountController");
const { verifyToken } = require("../../middlewares/authMiddleware"); // Your auth middleware

const router = express.Router();

// All routes require authentication
router.use(verifyToken);

router.route("/").get(getSavedBankAccounts).post(saveBankAccount);

router.route("/:accountId/default").patch(setDefaultBankAccount);

router.route("/:accountId").delete(deleteBankAccount);

module.exports = router;
