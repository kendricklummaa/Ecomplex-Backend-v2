const express = require("express");
const router = express.Router();
const {
  verifyToken, checkSession, 
} = require("../../../middlewares/authMiddleware");
const {
  getProfile,
  updatePhoneNumber,
} = require("../../../controllers/userController");

 router.use(verifyToken, checkSession );

router.get("/getProfile", getProfile);
router.patch("/phone", updatePhoneNumber); 

module.exports = router;
