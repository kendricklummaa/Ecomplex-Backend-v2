// controllers/reviewController.js
const mongoose = require('mongoose');
const Order = require('../models/Order');
const User = require('../models/User');
const Product = require('../models/Product');
const FactoryProduct = require('../models/FactoryProduct');


// const submitOrderReviews = async (req, res) => {
//   const session = await mongoose.startSession();
//   session.startTransaction();

//   try {
//     const orderId = req.body.orderId || req.params.orderId;
//     const reviews = req.body.reviews;

//      const buyerId = req.user._id;

//     const order = await Order.findOne({
//       _id: orderId,
//       buyerId,
//       status: 'completed',
//       hasReviewed: false
//     }).populate('items.productId');

//     if (!order) {
//       return res.status(400).json({ message: 'Invalid or already reviewed order' });
//     }

//     const buyer = await User.findById(buyerId).select('firstName lastName');
//     const buyerName = `${buyer.firstName} ${buyer.lastName || ''}`.trim();

//     let hasAnyReviewSaved = false;

//     for (const rev of reviews) {
//       let targetModel;
//       let targetId;
//       let targetDoc;

//         // Case 1: Review explicitly targets a product (frontend sent productId or factoryProductId)
//   if (rev.factoryProductId) {
//     targetModel = require('../models/FactoryProduct');
//     targetId = rev.factoryProductId;
//   } else if (rev.productId) {
//     targetModel = require('../models/Product');
//     targetId = rev.productId;
//   }
//   // Case 2: No product → store level review
//   else if (order.storeId) {
//     targetModel = order.storeType === 'factory'
//       ? require('../models/FactoryStore')
//       : require('../models/Store');
//     targetId = order.storeId;
//   } else {
//     continue;
//   }

//       targetDoc = await targetModel.findById(targetId).session(session);
//       if (!targetDoc) continue;

//       targetDoc.reviews.push({
//         buyerId,
//         buyerName,
//         rating: Number(rev.rating),
//         title: rev.title || '',
//         comment: rev.comment,
//         images: rev.images || [],
//         verified: true,
//         createdAt: new Date()
//       });

//       const total = targetDoc.reviews.reduce((sum, r) => sum + r.rating, 0);
//       targetDoc.avgRating = Number((total / targetDoc.reviews.length).toFixed(1));
//       targetDoc.reviewCount = targetDoc.reviews.length;

//       await targetDoc.save({ session });
//       hasAnyReviewSaved = true;
//     }

//     // if (!hasAnyReviewSaved) {
//     //   return res.status(400).json({ message: 'No valid targets to review' });
//     // }

//     order.hasReviewed = true;
//     order.reviewedAt = new Date();
//     await order.save({ session });

//     await session.commitTransaction();
//     res.json({ message: 'Reviews submitted successfully!' });
//   } catch (error) {
//     await session.abortTransaction();
//     console.error("Review submission failed:", error);
//     res.status(500).json({ message: 'Failed to submit reviews', error: error.message });
//   } finally {
//     session.endSession();
//   }
// };

const submitOrderReviews = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const orderId = req.body.orderId || req.params.orderId;
    const reviews = req.body.reviews;

    const buyerId = req.user._id;

    const order = await Order.findOne({
      _id: orderId,
      buyerId,
      status: 'completed',
      hasReviewed: false
    }).populate('items.productId items.factoryProductId').session(session);

    if (!order) {
      return res.status(400).json({ message: 'Invalid or already reviewed order' });
    }

    const buyer = await User.findById(buyerId).select('firstName lastName').session(session);
    const buyerName = `${buyer.firstName} ${buyer.lastName || ''}`.trim();

    let hasAnyReviewSaved = false;

    for (const rev of reviews) {
      let targetModel;
      let targetId;
      let targetDoc;

      // Priority 1: Explicit product/factoryProduct review
      if (rev.factoryProductId) {
        targetModel = require('../models/FactoryProduct');
        targetId = rev.factoryProductId;
      } else if (rev.productId) {
        targetModel = require('../models/Product');
        targetId = rev.productId;
      }
      // Priority 2: Store-level review (fallback for custom invoices)
      else if (order.storeId) {
        targetModel = order.storeType === 'factory' 
          ? require('../models/FactoryStore')
          : require('../models/Store');
        targetId = order.storeId;
       } 
            // else {
      //   console.log('[REVIEW SUBMIT] Skipping - no target (no product/store)');
      //   continue;

      else {
        // Save review directly on Order
        order.reviews.push({
          buyerId,
          buyerName,
          rating: Number(rev.rating),
          title: rev.title || '',
          comment: rev.comment,
          images: rev.images || [],
          verified: true,
          createdAt: new Date()
        });
        const total = order.reviews.reduce((sum, r) => sum + r.rating, 0);
        order.avgRating = Number((total / order.reviews.length).toFixed(1));
        order.reviewCount = order.reviews.length;

        hasAnyReviewSaved = true;
        continue;
      }

      targetDoc = await targetModel.findById(targetId).session(session);
      if (!targetDoc) {
        console.log('[REVIEW SUBMIT] Target not found:', targetId);
        continue;
      }

      targetDoc.reviews.push({
        buyerId,
        buyerName,
        rating: Number(rev.rating),
        title: rev.title || '',
        comment: rev.comment,
        images: rev.images || [],
        verified: true,
        createdAt: new Date()
      });

      const total = targetDoc.reviews.reduce((sum, r) => sum + r.rating, 0);
      targetDoc.avgRating = Number((total / targetDoc.reviews.length).toFixed(1));
      targetDoc.reviewCount = targetDoc.reviews.length;

      await targetDoc.save({ session });
      hasAnyReviewSaved = true;
    }

    if (!hasAnyReviewSaved) {
      await session.abortTransaction();
      return res.status(400).json({ message: 'No valid targets to review (no product or store found)' });
    }

    order.hasReviewed = true;
    order.reviewedAt = new Date();
    await order.save({ session });

    await session.commitTransaction();
    res.json({ message: 'Reviews submitted successfully!' });
  } catch (error) {
    await session.abortTransaction();
    console.error("Review submission failed:", error);
    res.status(500).json({ message: 'Failed to submit reviews', error: error.message });
  } finally {
    session.endSession();
  }
};

const canReviewProduct = async (req, res) => {
  try {
    const { targetId, type = 'product' } = req.query; // type: 'product' | 'factoryProduct' | 'store'
    const buyerId = req.user?._id;

    if (!buyerId || !targetId) return res.json({ canReview: false });

    let match = {
      buyerId,
      status: 'completed',
      hasReviewed: false
    };

    if (type === 'product') {
      match['items.productId'] = targetId;
    } else if (type === 'factoryProduct') {
      match['items.factoryProductId'] = targetId;
    } else if (type === 'store') {
      match.storeId = targetId;           // for pure custom invoice orders
    } else {
      return res.json({ canReview: false });
    }

    const eligible = await Order.exists(match);
    res.json({ canReview: !!eligible });
  } catch (error) {
    console.error(error);
    res.status(500).json({ canReview: false });
  }
};

// ADMIN: Add fake review (super-admin only) – now supports both Product and FactoryProduct
const addFakeReview = async (req, res) => {
  if (req.user.role !== "super-admin") {
    return res.status(403).json({ message: "Forbidden: Super admin only" });
  }

  const { productId, type = 'product' } = req.params; // type: 'product' | 'factoryProduct'
  const { buyerName, rating, title, comment, createdAt } = req.body;

  if (!buyerName || !comment || !rating) {
    return res.status(400).json({ message: "buyerName, rating, and comment are required" });
  }

  try {
    let Model;
    if (type === 'factoryProduct') {
      Model = require('../models/FactoryProduct');
    } else {
      Model = require('../models/Product');
    }

    const target = await Model.findById(productId);
    if (!target) {
      return res.status(404).json({ message: `${type === 'factoryProduct' ? 'Factory product' : 'Product'} not found` });
    }

    const fakeReview = {
      buyerId: new mongoose.Types.ObjectId(), // fake buyer
      buyerName: buyerName.trim(),
      rating: Number(rating),
      title: title?.trim() || "",
      comment: comment.trim(),
      images: [],
      helpful: 0,
      verified: true,
      createdAt: createdAt ? new Date(createdAt) : new Date(),
    };

    target.reviews.push(fakeReview);
    target.reviewCount = target.reviews.length;

    const totalRating = target.reviews.reduce((sum, r) => sum + r.rating, 0);
    target.avgRating = target.reviewCount > 0 
      ? Number((totalRating / target.reviewCount).toFixed(1))
      : 0;

    await target.save();

    res.json({ 
      message: "Fake review added successfully", 
      review: fakeReview,
      targetType: type 
    });
  } catch (error) {
    console.error("Add fake review error:", error);
    res.status(500).json({ message: "Failed to add review" });
  }
};

// ADMIN: Delete any review (super-admin only) – supports both Product and FactoryProduct
const deleteReview = async (req, res) => {
  if (req.user.role !== "super-admin") {
    return res.status(403).json({ message: "Forbidden: Super admin only" });
  }

  const { productId, reviewId, type = 'product' } = req.params;

  try {
    let Model;
    if (type === 'factoryProduct') {
      Model = require('../models/FactoryProduct');
    } else {
      Model = require('../models/Product');
    }

    const target = await Model.findById(productId);
    if (!target) {
      return res.status(404).json({ 
        message: `${type === 'factoryProduct' ? 'Factory product' : 'Product'} not found` 
      });
    }

    // Check if review exists before pulling
    const reviewExists = target.reviews.id(reviewId);
    if (!reviewExists) {
      return res.status(404).json({ message: "Review not found" });
    }

    // Remove the review using $pull
    await Model.updateOne(
      { _id: productId },
      { $pull: { reviews: { _id: reviewId } } }
    );

    // Re-fetch the updated document to calculate aggregates correctly
    const updatedTarget = await Model.findById(productId);

    updatedTarget.reviewCount = updatedTarget.reviews.length;
    updatedTarget.avgRating = updatedTarget.reviewCount > 0
      ? Number((updatedTarget.reviews.reduce((sum, r) => sum + r.rating, 0) / updatedTarget.reviewCount).toFixed(1))
      : 0;

    await updatedTarget.save();

    res.json({ message: "Review deleted successfully" });
  } catch (error) {
    console.error("Delete review error:", error);
    res.status(500).json({ message: "Failed to delete review", error: error.message });
  }
};

// Get single normal product WITH full reviews
const getProductWithReviews = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
      .select('name galleryImages avgRating reviewCount reviews')
      .lean();

    if (!product) return res.status(404).json({ message: "Product not found" });

    res.json({ product });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
};

// Get single factory product WITH full reviews
const getFactoryProductWithReviews = async (req, res) => {
  try {
    const product = await FactoryProduct.findById(req.params.id)
      .select('name galleryImages avgRating reviewCount reviews')
      .populate('factoryStore', 'name')
      .lean();

    if (!product) return res.status(404).json({ message: "Factory product not found" });

    res.json({ product });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
};


// const submitOrderReviews = async (req, res) => {
//   const session = await mongoose.startSession();
//   session.startTransaction();

//   try {
//     const { orderId, reviews } = req.body; // reviews = [{ productId, rating, title, comment, images }]
//     const buyerId = req.user._id;

//     const order = await Order.findOne({
//       _id: orderId,
//       buyerId,
//       status: 'completed',
//       hasReviewed: false
//     }).populate('items.productId');

//     if (!order) {
//       return res.status(400).json({
//         message: 'Invalid or already reviewed order'
//       });
//     }

//     const buyer = await User.findById(buyerId).select('firstName lastName');

//     for (const rev of reviews) {
//       const product = await Product.findById(rev.productId);
//       if (!product) continue;

//       product.reviews.push({
//         buyerId,
//         buyerName: `${buyer.firstName} ${buyer.lastName || ''}`.trim(),
//         rating: Number(rev.rating),
//         title: rev.title || '',
//         comment: rev.comment,
//         images: rev.images || [],
//         verified: true,
//         createdAt: new Date()
//       });

//       // Update avg rating
//       const total = product.reviews.reduce((sum, r) => sum + r.rating, 0);
//       product.avgRating = Number((total / product.reviews.length).toFixed(1));
//       product.reviewCount = product.reviews.length;

//       await product.save({ session });
//     }

//     order.hasReviewed = true;
//     order.reviewedAt = new Date();
//     await order.save({ session });

//     await session.commitTransaction();
//     res.json({ message: 'Reviews submitted successfully!' });
//   } catch (error) {
//     await session.abortTransaction();
//     console.error(error);
//     res.status(500).json({ message: 'Failed to submit reviews' });
//   } finally {
//     session.endSession();
//   }
// };

// controllers/reviewController.js – updated submitOrderReviews

// controllers/reviewController.js





// Check if user can review this product
// const canReviewProduct = async (req, res) => {
//   try {
//     const { productId } = req.params;
//     const buyerId = req.user?._id;

//     if (!buyerId) return res.json({ canReview: false });

//     const eligibleOrder = await Order.exists({
//       buyerId,
//       'items.productId': productId,
//       status: 'completed',
//       hasReviewed: false
//     });

//     res.json({ canReview: !!eligibleOrder });
//   } catch (error) {
//     res.status(500).json({ canReview: false });
//   }
// };

module.exports = {submitOrderReviews, canReviewProduct, addFakeReview, deleteReview, getProductWithReviews, getFactoryProductWithReviews };