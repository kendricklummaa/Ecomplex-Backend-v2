const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const { createPayoutRequest, getVendorPayoutRequests, confirmPayout } = require('../../controllers/payoutController');

router.post('/payouts', verifyToken, createPayoutRequest);
router.get('/payouts', verifyToken, getVendorPayoutRequests);
router.post('/payouts/:requestId/confirm', verifyToken, confirmPayout);

module.exports = router;