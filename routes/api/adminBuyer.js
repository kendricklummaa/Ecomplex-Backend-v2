// routes/api/adminBuyer.js
const express = require('express');
const router = express.Router();
const {
  getAllBuyers,
  getBuyerDetails,
  suspendBuyer,
  deleteBuyer,
  getBuyerOrders
} = require('../../controllers/adminBuyerController');
const { verifyToken } = require('../../middlewares/authMiddleware');
const { restrictToRole } = require('../../middlewares/roleMiddleware');

router.use(verifyToken, restrictToRole("super-admin"));

router.get('/', getAllBuyers);
router.get('/:id', getBuyerDetails);
router.get('/:id/orders', getBuyerOrders);
router.post('/:id/suspend', suspendBuyer);
router.delete('/:id', deleteBuyer);

module.exports = router;
