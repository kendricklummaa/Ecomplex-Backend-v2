// routes/couponRoutes.js
const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const { restrictToRole } = require('../../middlewares/roleMiddleware');
const { createCoupon, validateCoupon, useCoupon, getMyCoupons, deleteCoupon } = require('../../controllers/couponController');

router.post('/', verifyToken, createCoupon);
router.post('/validate', verifyToken, validateCoupon);
router.post('/use', verifyToken, useCoupon);
router.get('/my', verifyToken, getMyCoupons);
router.delete('/:id', verifyToken, deleteCoupon);

module.exports = router;