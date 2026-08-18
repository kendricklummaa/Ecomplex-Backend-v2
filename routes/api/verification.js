const express = require('express');
const router = express.Router();
const { verifyOrder } = require('../../controllers/verificationController');
const { verifyToken } = require('../../middlewares/authMiddleware');

router.post('/orders/:id/verify', verifyToken, verifyOrder);

module.exports = router;