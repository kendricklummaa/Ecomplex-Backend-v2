// routes/favorites.js
const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const { restrictToRole } = require('../../middlewares/roleMiddleware');
const { getFavorites, toggleFavoriteProduct, toggleFavoriteStore, addFakeLikesToStore } = require('../../controllers/favoriteController');


router.get('/', verifyToken, getFavorites);
router.post('/product/:productId', verifyToken, toggleFavoriteProduct);
router.post('/store/:storeId', verifyToken, toggleFavoriteStore);

router.post('/stores/:storeId/fake-likes', verifyToken, restrictToRole("super-admin"), addFakeLikesToStore);

module.exports = router;
