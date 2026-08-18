const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const { restrictToRole } = require('../../middlewares/roleMiddleware');
const { getFees, updateFees } = require('../../controllers/feeController');

router.get('/',  getFees);
router.post('/', verifyToken, restrictToRole('super-admin'), updateFees);


module.exports = router;