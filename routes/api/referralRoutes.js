// routes/referralRoutes.js
const express = require('express');
const router = express.Router();
const referralController = require('../../controllers/referralController');
const { verifyToken } = require('../../middlewares/authMiddleware');

// Admin
router.get('/search-users', verifyToken, referralController.searchUsers);
// Partner
router.get('/my-dashboard', verifyToken, referralController.getMyDashboard);

router.post('/', verifyToken, referralController.createPartner);
router.get('/', verifyToken, referralController.getAllPartners);
router.get('/:id', verifyToken, referralController.getPartnerById);           // ← NEW
router.patch('/:id/toggle', verifyToken, referralController.togglePartner);
router.patch('/:partnerId/withdrawals/:withdrawalId/approve', verifyToken, referralController.approveWithdrawal); // ← NEW

// Partner
router.post('/withdraw', verifyToken, referralController.requestWithdrawal);
router.post('/bank-details', verifyToken, referralController.saveBankDetails); // ← NEW

module.exports = router;