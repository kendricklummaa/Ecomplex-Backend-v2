const mongoose = require('mongoose');
const FactoryStore = require('../models/FactoryStore');
const FactoryProduct = require('../models/FactoryProduct');
const Order = require("../models/Order");
const slugify = require('slugify');
const logger = require('../middlewares/logger');
const { deleteCloudinaryMedia } = require('../utils/cloudinary');
const { uploadImage } = require('../config/cloudinary');

// ── PUBLIC ──────────────────────────────────────────────────────

exports.getLatestFactoryProducts = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;

    const products = await FactoryProduct.find({ status: 'active' })
      .populate('factoryStore', 'name slug businessType')
      .select('name description galleryImages stockQuantity minOrderQuantity totalSold fakeSold avgRating reviewCount factoryStore createdAt')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    const productIds = products.map(p => p._id);

    const sales = await Order.aggregate([
      { $match: { "items.factoryProductId": { $in: productIds }, status: { $in: ["delivered", "completed"] } } },
      { $unwind: "$items" },
      { $match: { "items.factoryProductId": { $in: productIds } } },
      { $group: { _id: "$items.factoryProductId", realSold: { $sum: "$items.quantity" } } }
    ]);

    const salesMap = Object.fromEntries(sales.map(s => [s._id.toString(), s.realSold]));

    const enriched = products.map(p => ({
      ...p,
      realSold: salesMap[p._id.toString()] || 0,
      totalSold: (salesMap[p._id.toString()] || 0) + (p.fakeSold || 0),
    }));

    res.status(200).json({ products: enriched });
  } catch (error) {
    logger.error('Failed to fetch latest factory products', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getAllFactories = async (req, res) => {
  try {
    // Step 1: Fetch all active factories (basic fields)
    const factories = await FactoryStore.find({ status: 'active' })
      .select('name slug images description location deliveryScope allowedDeliveryStates whatsapp views businessType favoritesCount avgRating reviewCount')
      .sort({ createdAt: -1 })
      .lean();

    if (!factories.length) {
      return res.status(200).json({ factories: [] });
    }

    // Step 2: Get product counts + aggregated review/sales stats for each factory
    const factoryIds = factories.map(f => f._id);

    const productStats = await FactoryProduct.aggregate([
      {
        $match: {
          factoryStore: { $in: factoryIds },
          status: 'active'
        }
      },
      {
        $group: {
          _id: "$factoryStore",
          totalProducts: { $sum: 1 },
          totalRatingSum: { $sum: "$avgRating" },
          totalReviewCount: { $sum: "$reviewCount" }
        }
      }
    ]);

    // Convert to map for quick lookup
    const statsMap = Object.fromEntries(
      productStats.map(s => [
        s._id.toString(),
        {
          totalProducts: s.totalProducts,
          productAvgRating: s.totalProducts > 0 ? (s.totalRatingSum / s.totalProducts).toFixed(1) : "0.0",
          productReviewCount: s.totalReviewCount
        }
      ])
    );

    // Step 3: Enrich factories with product stats
    const enrichedFactories = factories.map(factory => {
      const stats = statsMap[factory._id.toString()] || {
        totalProducts: 0,
        productAvgRating: "0.0",
        productReviewCount: 0
      };

      return {
        ...factory,
        totalProducts: stats.totalProducts,
        productAvgRating: stats.productAvgRating,     // aggregated from products
        productReviewCount: stats.productReviewCount, // total reviews across products
      };
    });

    res.status(200).json({ factories: enrichedFactories });
  } catch (error) {
    logger.error('Failed to fetch factories', error);
    res.status(500).json({ message: 'Error fetching factories' });
  }
};

exports.getFactoryBySlug = async (req, res) => {
  const { slug } = req.params;
  try {
    const factory = await FactoryStore.findOne({ slug, status: 'active' })
      .select(
        'name slug images description address location deliveryScope allowedDeliveryStates whatsapp socialLinks views owner favoritesCount avgRating reviewCount reviews' // ← ensure reviews is here
      )
      .lean();

    if (!factory) return res.status(404).json({ message: 'Factory not found' });

    FactoryStore.updateOne({ _id: factory._id }, { $inc: { views: 1 } }).catch(() => {});

    const products = await FactoryProduct.find({
      factoryStore: factory._id,
      status: 'active',
    })
      .select(
        'name description galleryImages stockQuantity minOrderQuantity totalSold views avgRating reviewCount fakeSold realSold reviews' // ← added reviews here!
      )
      .sort({ createdAt: -1 })
      .lean();

    // Enrich realSold (you already have this — keep it)
    const productIds = products.map(p => p._id);
    const sales = await Order.aggregate([
      { $match: { "items.factoryProductId": { $in: productIds }, status: { $in: ["delivered", "completed"] } } },
      { $unwind: "$items" },
      { $match: { "items.factoryProductId": { $in: productIds } } },
      { $group: { _id: "$items.factoryProductId", realSold: { $sum: "$items.quantity" } } }
    ]);

    const salesMap = Object.fromEntries(sales.map(s => [s._id.toString(), s.realSold]));

    const enrichedProducts = products.map(p => ({
      ...p,
      realSold: salesMap[p._id.toString()] || 0,
      totalSold: (salesMap[p._id.toString()] || 0) + (p.fakeSold || 0),
    }));

    res.status(200).json({
      factory,
      products: enrichedProducts
    });
  } catch (error) {
    logger.error(`Failed to fetch factory ${slug}`, error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getFactoryProduct = async (req, res) => {
  const { id } = req.params;
  try {
    const product = await FactoryProduct.findById(id)
      .populate({
        path: 'factoryStore',
        select: 'name slug whatsapp status owner avgRating reviewCount reviews'
      })
      .select(
        'name description galleryImages stockQuantity minOrderQuantity totalSold views avgRating reviewCount fakeSold realSold reviews' // ← ensure reviews is selected
      )
      .lean();

    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }

    // Real sold calculation
    const sales = await Order.aggregate([
      { $match: { "items.factoryProductId": product._id, status: { $in: ["delivered", "completed"] } } },
      { $unwind: "$items" },
      { $match: { "items.factoryProductId": product._id } },
      { $group: { _id: null, realSold: { $sum: "$items.quantity" } } }
    ]);

    const realSold = sales[0]?.realSold || 0;
    const fakeSold = product.fakeSold || 0;

    const enrichedProduct = {
      ...product,
      realSold,
      totalSold: realSold + fakeSold,
    };

    FactoryProduct.updateOne({ _id: id }, { $inc: { views: 1 } }).catch(() => {});

    res.status(200).json({ product: enrichedProduct });
  } catch (error) {
    logger.error(`Failed to fetch factory product ${id}`, error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.createFactoryStore = async (req, res) => {
  let uploadedImages = []; // ← Declare here so catch can access it

  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const { name, description, address, location, deliveryScope, allowedDeliveryStates, whatsapp, socialLinks, businessType  } = req.body;
    const storeImages = req.files?.images || [];

    if (!name || !whatsapp) {
      return res.status(400).json({ message: 'Name and WhatsApp are required' });
    }

    const slug = slugify(name, { lower: true, strict: true });
    const existing = await FactoryStore.findOne({ slug });
    if (existing) {
      return res.status(400).json({ message: 'Name already taken — try a different one' });
    }

    // Upload images to Cloudinary
    if (storeImages.length > 0) {
      uploadedImages = await Promise.all(
        storeImages.map(async (file) => {
          if (!file?.path) throw new Error('Invalid file path');
          return await uploadImage(file.path, 'ecom/factories');
        })
      );
    }

    // location is already an object from body-parser — do NOT JSON.parse it again
    const factoryLocation = typeof location === 'object' ? location : (location ? JSON.parse(location) : {});

    const factory = await FactoryStore.create({
      name,
      slug,
      description,
      images: uploadedImages,
      address,
      location: factoryLocation,
      deliveryScope: deliveryScope || 'nationwide',
      allowedDeliveryStates: allowedDeliveryStates ? (Array.isArray(allowedDeliveryStates) ? allowedDeliveryStates : JSON.parse(allowedDeliveryStates)) : [],
      whatsapp: whatsapp.replace(/\D/g, ''),
      socialLinks: socialLinks ? (typeof socialLinks === 'object' ? socialLinks : JSON.parse(socialLinks)) : {},
        businessType: businessType || 'factory', 
      owner: req.user._id,
    });

    res.status(201).json({ message: 'Factory created', factory });
  } catch (error) {
    logger.error('Failed to create factory store', error);

    // Clean up any successfully uploaded images
    if (uploadedImages?.length > 0) {
      try {
        await deleteCloudinaryMedia(uploadedImages);
      } catch (cleanupErr) {
        logger.error('Failed to cleanup images after error', cleanupErr);
      }
    }

    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

exports.updateFactoryStore = async (req, res) => {
  const { slug } = req.params;
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const factory = await FactoryStore.findOne({ slug, owner: req.user._id });
    if (!factory) {
      return res.status(404).json({ message: 'Factory not found or not yours' });
    }

    const { 
      name, 
      description, 
      address, 
      location,           // ← this will be a string like "Lagos" or empty
      deliveryScope, 
      allowedDeliveryStates, 
      whatsapp, 
      socialLinks 
    } = req.body;

    const newImages = req.files?.images || [];

    // Handle new images
    let updatedImages = factory.images || [];
    if (newImages.length > 0) {
      const uploaded = await Promise.all(
        newImages.map(async (file) => await uploadImage(file.path, 'ecom/factories'))
      );
      updatedImages = [...updatedImages, ...uploaded];
    }

    // Update fields safely
    if (name) {
      factory.name = name;
      factory.slug = slugify(name, { lower: true, strict: true });
    }
    if (description) factory.description = description;
    if (address) factory.address = address;

    // FIXED: Safe location handling (same as create)
    if (location) {
      if (typeof location === 'string') {
        try {
          factory.location = JSON.parse(location);   // in case you ever send full JSON
        } catch (e) {
          // If it's just a state string from frontend (most common case)
          factory.location = { state: location };
        }
      } else if (typeof location === 'object') {
        factory.location = location;
      }
    }

    if (deliveryScope) factory.deliveryScope = deliveryScope;

    if (allowedDeliveryStates) {
      if (typeof allowedDeliveryStates === 'string') {
        try {
          factory.allowedDeliveryStates = JSON.parse(allowedDeliveryStates);
        } catch (e) {
          factory.allowedDeliveryStates = allowedDeliveryStates.split(',').map(s => s.trim());
        }
      } else {
        factory.allowedDeliveryStates = allowedDeliveryStates;
      }
    }

    if (whatsapp) factory.whatsapp = whatsapp.replace(/\D/g, '');

    if (socialLinks) {
      if (typeof socialLinks === 'string') {
        try {
          factory.socialLinks = JSON.parse(socialLinks);
        } catch (e) {
          factory.socialLinks = {};
        }
      } else {
        factory.socialLinks = socialLinks;
      }
    }

    factory.images = updatedImages;

    await factory.save();

    res.status(200).json({ 
      message: 'Factory updated successfully', 
      factory 
    });
  } catch (error) {
    logger.error('Failed to update factory', error);
    res.status(500).json({ 
      message: 'Server error', 
      error: error.message 
    });
  }
};

exports.deleteFactoryStore = async (req, res) => {
  const { slug } = req.params;
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const factory = await FactoryStore.findOneAndDelete({ slug, owner: req.user._id });
    if (!factory) {
      return res.status(404).json({ message: 'Not found or not authorized' });
    }

    // Delete related products
    await FactoryProduct.deleteMany({ factoryStore: factory._id });

    // Clean up images
    if (factory.images?.length > 0) {
      await deleteCloudinaryMedia(factory.images);
    }

    res.status(200).json({ message: 'Factory deleted' });
  } catch (error) {
    logger.error('Failed to delete factory', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.createFactoryProduct = async (req, res) => {
  let galleryImages = [];
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const { factoryId, name, description, stockQuantity, minOrderQuantity } = req.body;
    const galleryFiles = req.files?.galleryImages || [];

    if (!factoryId || !mongoose.Types.ObjectId.isValid(factoryId)) {
      return res.status(400).json({ message: 'Valid factoryId required' });
    }

    if (!name || !description) {
      return res.status(400).json({ message: 'Name and description required' });
    }

    // Find factory and verify ownership
    const factory = await FactoryStore.findOne({ _id: factoryId, owner: req.user._id });
    if (!factory) {
      return res.status(404).json({ message: 'Factory not found or not yours' });
    }

    // Upload gallery files (images + video)
if (galleryFiles.length > 0) {
  galleryImages = await Promise.all(
    galleryFiles.map(async (file) => {
      if (!file?.path) throw new Error('Invalid file path');

      const isVideo = file.mimetype.startsWith("video/");
      const folder = isVideo ? "ecom/factory-product-videos" : "ecom/factory-products";

      return await uploadImage(file.path, folder, file.mimetype);   // ← Pass mimetype here
    })
  );
}

// Validate gallery files (max 10, max 4 video)
let videoCount = 0;
for (const file of galleryFiles) {
  if (file.mimetype.startsWith("video/")) {
    videoCount++;
    if (videoCount > 4) {
      return res.status(400).json({ message: "Only four video is allowed" });
    }
    if (file.size > 10 * 1024 * 1024) {
      return res.status(400).json({ message: "Video must be ≤ 10MB" });
    }
  }
}

    const product = await FactoryProduct.create({
      name,
      description,
      galleryImages,
      stockQuantity: stockQuantity ? Number(stockQuantity) : undefined,
      minOrderQuantity: minOrderQuantity ? Number(minOrderQuantity) : undefined,
      factoryStore: factory._id,
    });

    res.status(201).json({ message: 'Product created', product });
  } catch (error) {
    logger.error('Failed to create factory product', error);
    if (galleryImages?.length > 0) {
      await deleteCloudinaryMedia(galleryImages);
    }
    res.status(500).json({ message: 'Server error' });
  }
};

exports.updateFactoryProduct = async (req, res) => {
  const { id } = req.params;
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const product = await FactoryProduct.findById(id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    const factory = await FactoryStore.findOne({ _id: product.factoryStore, owner: req.user._id });
    if (!factory) return res.status(403).json({ message: 'Not authorized' });

    const { name, description, stockQuantity, minOrderQuantity } = req.body;
    const newGalleryFiles = req.files?.galleryImages || [];

    // Handle new files (images + video)
    let updatedImages = product.galleryImages || [];

    if (newGalleryFiles.length > 0) {
      const uploaded = await Promise.all(
        newGalleryFiles.map(async (file) => {
          if (!file?.path) throw new Error('Invalid file path');

          const isVideo = file.mimetype.startsWith("video/");
          const folder = isVideo ? "ecom/factory-product-videos" : "ecom/factory-products";

          return await uploadImage(file.path, folder, file.mimetype);
        })
      );
      updatedImages = [...updatedImages, ...uploaded];
    }

    // Video validation
    let videoCount = updatedImages.filter(url => 
      typeof url === 'string' && url.includes('video')
    ).length;

    if (videoCount > 4) {
      return res.status(400).json({ message: "Only four video is allowed" });
    }

    // Update fields
    if (name) product.name = name;
    if (description) product.description = description;
    if (stockQuantity !== undefined) product.stockQuantity = Number(stockQuantity);
    if (minOrderQuantity !== undefined) product.minOrderQuantity = Number(minOrderQuantity);
    
    product.galleryImages = updatedImages;

    await product.save();

    res.status(200).json({ message: 'Product updated successfully', product });
  } catch (error) {
    logger.error('Failed to update factory product', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

exports.deleteFactoryProduct = async (req, res) => {
  const { id } = req.params;
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const product = await FactoryProduct.findById(id);
    if (!product) return res.status(404).json({ message: 'Not found' });

    const factory = await FactoryStore.findOne({ _id: product.factoryStore, owner: req.user._id });
    if (!factory) return res.status(403).json({ message: 'Not authorized' });

    // Cleanup images
    if (product.galleryImages?.length > 0) {
      await deleteCloudinaryMedia(product.galleryImages);
    }

    await product.deleteOne();
    res.status(200).json({ message: 'Product deleted' });
  } catch (error) {
    logger.error('Failed to delete factory product', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getMyFactories = async (req, res) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const factories = await FactoryStore.find({ owner: req.user._id })
      .select('name slug')
      .sort({ createdAt: -1 });

    res.status(200).json({ factories });
  } catch (err) {
  console.error("Failed to fetch my factories:", err);
  const errorMessage = err.response?.data?.message || err.message || "Failed to load your factories";
  toast.error(errorMessage);
}
};

exports.getAllFactoryProducts = async (req, res) => {
  try {
    const products = await FactoryProduct.find({ status: 'active' })
      .populate('factoryStore', 'name slug')
      .select(
        'name description galleryImages stockQuantity minOrderQuantity totalSold views avgRating reviewCount fakeSold factoryStore'
      )
      .sort({ createdAt: -1 })
      .lean();

    if (!products.length) {
      return res.status(200).json({ factoryProducts: [] });
    }

    const productIds = products.map(p => p._id);

    const sales = await Order.aggregate([
      { $match: { "items.factoryProductId": { $in: productIds }, status: { $in: ["delivered", "completed"] } } },
      { $unwind: "$items" },
      { $match: { "items.factoryProductId": { $in: productIds } } },
      { $group: { _id: "$items.factoryProductId", realSold: { $sum: "$items.quantity" } } }
    ]);

    const salesMap = Object.fromEntries(sales.map(s => [s._id.toString(), s.realSold]));

    const enriched = products.map(p => ({
      ...p,
      realSold: salesMap[p._id.toString()] || 0,
      fakeSold: p.fakeSold || 0,
      totalSold: (salesMap[p._id.toString()] || 0) + (p.fakeSold || 0)
    }));

    res.status(200).json({ factoryProducts: enriched });
  } catch (error) {
    logger.error('Failed to fetch all factory products', error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.deleteFactoryProductMedia = async (req, res) => {
  console.log("🔥 HIT DELETE MEDIA ROUTE");
  console.log("BODY:", req.body);
  
  const { id } = req.params;
  const { mediaUrl } = req.body;   // Send the URL you want to delete

  try {
    const product = await FactoryProduct.findById(id);
    if (!product) return res.status(404).json({ message: 'Product not found' });

    // Check ownership
    const factory = await FactoryStore.findOne({ _id: product.factoryStore, owner: req.user._id });
    if (!factory) return res.status(403).json({ message: 'Not authorized' });

    // Remove from array
    product.galleryImages = product.galleryImages.filter(url => url !== mediaUrl);

    await product.save();

    // Optional: Delete from Cloudinary
    await deleteCloudinaryMedia([mediaUrl]);

    res.status(200).json({ message: 'Media deleted successfully' });
  } catch (error) {
    logger.error('Failed to delete factory product media', error);
    res.status(500).json({ message: 'Server error' });
  }
};

//   try {
//     const products = await FactoryProduct.find({ status: 'active' })
//       .populate('factoryStore', 'name slug') // optional: include factory name/slug
//       .select(
//         'name description galleryImages stockQuantity minOrderQuantity totalSold views avgRating reviewCount factoryStore'
//       )
//       .sort({ createdAt: -1 })
//       .lean();

//     res.status(200).json({ 
//       factoryProducts: products,
//       count: products.length 
//     });
//   } catch (error) {
//     logger.error('Failed to fetch all factory products', error);
//     res.status(500).json({ message: 'Server error', error: error.message });
//   }
// };