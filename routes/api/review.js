const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const { submitOrderReviews, canReviewProduct, addFakeReview, deleteReview, getProductWithReviews, getFactoryProductWithReviews } = require('../../controllers/reviewController');


router.post('/submit', verifyToken, submitOrderReviews);
router.get('/can-review/:productId', verifyToken, canReviewProduct);

router.get('/products/:id', getProductWithReviews);
router.get('/factory-products/:id', getFactoryProductWithReviews);


// Super admin only routes
router.post('/products/:productId/reviews', verifyToken, addFakeReview);
router.delete('/products/:productId/reviews/:reviewId', verifyToken, deleteReview);

// For factory products — NEW
router.post('/factory-products/:productId/reviews', verifyToken, (req, res) => {
  req.params.type = 'factoryProduct'; // pass type to controller
  addFakeReview(req, res);
});

router.delete('/factory-products/:productId/reviews/:reviewId', verifyToken, (req, res) => {
  req.params.type = 'factoryProduct';
  deleteReview(req, res);
});




module.exports = router;