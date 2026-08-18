const express = require('express');
const router = express.Router();
const { getWallet, retryBankAccount, getAllTransactions  } = require('../../controllers/walletController');
const { verifyToken } = require('../../middlewares/authMiddleware');
const rateLimit = require('express-rate-limit');

const walletRetryRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: { message: "Too many account retry attempts, please try again later" },
});

router.get('/', verifyToken, getWallet);
router.post('/retry-account', walletRetryRateLimit, verifyToken, retryBankAccount);
router.get('/transactions', verifyToken, getAllTransactions );

module.exports = router; 
