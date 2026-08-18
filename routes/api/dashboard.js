// backend/routes/api/vendor.js
const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const { restrictToRole } = require('../../middlewares/roleMiddleware');
const { getVendorDashboardStats } = require('../../controllers/vendorDahboardController');
const { getAdminDashboard } = require('../../controllers/adminDashboardController');


router.get('/vendor/stats', verifyToken, getVendorDashboardStats);
router.get('/admin/', verifyToken, restrictToRole("super-admin"), getAdminDashboard);

module.exports = router;



