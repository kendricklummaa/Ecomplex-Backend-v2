const express = require('express');
const router = express.Router();
const { getAllVendors, getVendorDetails, suspendVendor, deleteVendor, getVendorActivity } = require('../../controllers/adminVendorController');
const { verifyToken } = require('../../middlewares/authMiddleware');
const { restrictToRole } = require('../../middlewares/roleMiddleware');

router.use(verifyToken, restrictToRole("super-admin"));

router.get('/', getAllVendors);
router.get('/:id', getVendorDetails);
router.get('/:id/activity', getVendorActivity);
router.post('/:id/suspend', suspendVendor);
router.delete('/:id', deleteVendor);



module.exports = router;
