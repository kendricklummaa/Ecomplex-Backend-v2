const express = require('express');
const { handleBillstackWebhook } = require('../../../services/billstackService');
const router = express.Router();


router.post('/billstack', handleBillstackWebhook);

module.exports = router;