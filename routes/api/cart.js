const express = require("express");
const router = express.Router();
const {
  addToCart,
  getCart,
  updateCart,
  removeFromCart,
  clearCart,
} = require("../../controllers/cartController");
const { verifyToken } = require("../../middlewares/authMiddleware");

router.post("/add", verifyToken, addToCart);
router.get("/", verifyToken, getCart);
router.patch("/update", verifyToken, updateCart);
router.delete("/remove/:itemId", verifyToken, removeFromCart);
router.delete("/", verifyToken, clearCart);

module.exports = router;
