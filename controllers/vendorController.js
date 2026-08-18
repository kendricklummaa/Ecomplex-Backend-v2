const mongoose = require("mongoose");
const Store = require("../models/Store");
const User = require("../models/User");
const Product = require("../models/Product");
const FactoryStore = require("../models/FactoryStore");
const { uploadImage } = require("../config/cloudinary");
const logger = require("../middlewares/logger");
const Order = require("../models/Order");
const redis = require("../lib/redis");
const {
  deleteCloudinaryMedia,
  extractPublicId,
} = require("../utils/cloudinary");
const FactoryProduct = require("../models/FactoryProduct");
const { canCreateStore, getUserPlan } = require("../utils/subscriptionPlans");
const { uploadMedia } = require("../config/aws");

const CACHE_KEY = "products:ranked:v2";
const A_CACHE_KEY = "products:new-arrivals:v1";
const S_CACHE_KEY = "stores:ranked:v1";
const CACHE_TTL = 300;

const slugify = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

const buildProductSlug = (product) =>
  `${slugify(product.name)}-${product._id.toString()}`;

const resolveGalleryImages = (p) => {
  // 1️⃣ Explicit gallery images
  const gallery =
    p.galleryImages?.map((img) =>
      typeof img === "string" ? img : img?.secure_url || img?.url,
    ) || [];

  if (gallery.length > 0) return gallery;

  // 2️⃣ Fallback → variation images
  const variationImage =
    p.variations
      ?.map((v) =>
        typeof v.image === "string"
          ? v.image
          : v.image?.secure_url || v.image?.url,
      )
      .find(Boolean) || null;

  return [variationImage];
};

const createStore = async (req, res, next) => {
  const {
    name,
    description,
    address,
    subdomain,
    socialLinks,
    category,
    state,
    lgas,
  } = req.body;
  const storeImages = req.files?.images || [];
  const parsedLgas = lgas ? JSON.parse(lgas) : [];

  try {
    if (!name || !description || !address || !subdomain) {
      logger.warn({ message: "Missing required fields", ip: req.clientIp });
      return res.status(400).json({
        message: "Please provide name, description, address, and subdomain",
      });
    }

    const subdomainRegex = /^[a-zA-Z0-9-]+$/;
    if (!subdomainRegex.test(subdomain)) {
      logger.warn({
        message: "Invalid subdomain format",
        subdomain,
        ip: req.clientIp,
      });
      return res
        .status(400)
        .json({
          message:
            "Subdomain must be alphanumeric with hyphens e.g bella-store",
        });
    }
    const existingStore = await Store.findOne({ subdomain });
    if (existingStore) {
      logger.warn({
        message: "Subdomain already taken",
        subdomain,
        ip: req.clientIp,
      });
      return res.status(400).json({ message: "Subdomain already taken" });
    }

    const user = await User.findOne({ uid: req.user.uid });
    if (!user) {
      logger.warn({
        message: "User not found",
        uid: req.user.uid,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "User not found" });
    }

    // === SUBSCRIPTION CHECK ===
    const currentStores = await Store.countDocuments({ vendor: user._id });
    const plan = getUserPlan(user);

    if (currentStores >= plan.storesAllowed) {
      return res.status(403).json({
        message: `You have reached the maximum number of stores (${plan.storesAllowed}) allowed in your ${plan.name} plan.`,
        upgrade: true,
        currentPlan: user.subscriptionPlan,
        limit: plan.storesAllowed,
      });
    }

    let uploadedImages = [];
    if (storeImages.length > 0) {
      uploadedImages = await Promise.all(
        storeImages.map(async (file) => {
          if (!file || !file.path || typeof file.path !== "string") {
            throw new Error(
              `Invalid or missing file path for ${
                file?.originalname || "unknown file"
              }`,
            );
          }
          return await uploadMedia(file.path, "ecom/stores");
        }),
      );
    }

    const store = new Store({
      name,
      description,
      category,
      images: uploadedImages,
      socialLinks: socialLinks ? JSON.parse(socialLinks) : {},
      subdomain: subdomain.toLowerCase(),
      vendor: user._id,
      storeLocation: {
        state,
        lgas: parsedLgas,
        address,
      },
      status: "active",
    });

    await store.save();
    await redis.del("stores:ranked:v1");

    // Upgrade buyer to vendor
    if (user.role === "buyer") {
      user.role = "vendor";
      await user.save();
    }

    await User.findOneAndUpdate(
      { _id: user._id },
      { $push: { stores: store._id } },
    );

    return res
      .status(201)
      .json({ message: "Store created successfully", store });
  } catch (error) {
    logger.error({
      message: "Store creation failed",
      error: error.message,
      ip: req.clientIp,
    });
    if (uploadedImages.length > 0) {
      await deleteCloudinaryMedia(uploadedImages);
    }
    return res
      .status(500)
      .json({ message: "Error occurred", error: error.message });
  }
};

const getStore = async (req, res, next) => {
  const { id } = req.params;

  try {
    const store = await Store.findById(id)
      .populate({
        path: "products",
        match: { status: "active" },
      })
      .lean();
    if (!store) {
      logger.warn({
        message: "Store not found",
        storeId: id,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Store not found" });
    }

    store.views += 1;
    await Store.findByIdAndUpdate(id, { views: store.views });

    res.status(200).json({ store });
  } catch (error) {
    logger.error({
      message: "Failed to fetch store",
      error: error.message,
      ip: req.clientIp,
    });
    res.status(500).json({ message: "Error occurred", error: error.message });
    next(error);
  }
};

const getStoreBySubdomain = async (req, res, next) => {
  const { subdomain } = req.params;

  try {
    const store = await Store.findOne({ subdomain })
      .populate({
        path: "products",
        match: { status: "active" },
        select:
          "name price slug stock category galleryImages variations reviews avgRating reviewCount fakeSold isHot",
        populate: {
          path: "store",
          select: "name subdomain _id",
        },
      })
      .lean();

    if (!store) {
      logger.warn({
        message: "Store not found",
        subdomain,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Store not found" });
    }

    // ===== Build response FIRST =====

    const productIds = store.products.map((p) => p._id);
    let salesMap = {};

    if (productIds.length > 0) {
      const salesAggregation = await Order.aggregate([
        {
          $match: {
            status: { $in: ["delivered", "completed"] },
            "items.productId": { $in: productIds },
          },
        },
        { $unwind: "$items" },
        {
          $match: {
            "items.productId": { $in: productIds },
          },
        },
        {
          $group: {
            _id: "$items.productId",
            totalSold: { $sum: "$items.quantity" },
          },
        },
      ]);

      salesAggregation.forEach((sale) => {
        salesMap[sale._id.toString()] = sale.totalSold;
      });
    }

    const transformedProducts = store.products.map((p) => {
      const realSold = salesMap[p._id.toString()] || 0;
      const fakeSold = p.fakeSold || 0;

      return {
        _id: p._id,
        name: p.name,
        price: p.price,
        reviewCount: p.reviewCount || 0,
        avgRating: p.avgRating || 0,
        store: p.store,
        slug: buildProductSlug(p),
        stock: p.stock,
        category: p.category,
        realSold: salesMap[p._id.toString()] || 0,
        fakeSold: p.fakeSold || 0,
        totalSold: realSold + fakeSold || 0,
        isHot: p.isHot || false,
        reviews: p.reviews || [],
        galleryImages:
          p.galleryImages?.map((img) =>
            typeof img === "string" ? img : img.secure_url || img.url,
          ) || [],
        variations:
          p.variations?.map((v) => ({
            ...v,
            image: v.image
              ? typeof v.image === "string"
                ? v.image
                : v.image.secure_url || v.image.url
              : null,
          })) || [],
      };
    });

    const responseStore = {
      ...store,
       vendor: store.vendor,
      products: transformedProducts,
    };

    // ===== VIEW COUNT (NON-BLOCKING) =====

    const ua = req.headers["user-agent"] || "";
    const isBot = /bot|crawl|spider|preview/i.test(ua);

    if (!isBot && req.visitorId) {
      const storeViewKey = `store:view:${store._id}:${req.visitorId}`;

      redis
        .setnx(storeViewKey, "1")
        .then(async (wasSet) => {
          if (wasSet === 1) {
            // First time this visitor views this store
            await redis.expire(storeViewKey, 60 * 60 * 24);

            logger.info("New viewer added");

            await Store.updateOne({ _id: store._id }, { $inc: { views: 1 } });
          }
        })
        .catch((err) => {
          logger.warn({
            message: "View count skipped (Upstash error)",
            error: err.message,
          });
        });
    }

    // ===== Respond immediately =====
    return res.status(200).json({ store: responseStore });
  } catch (error) {
    logger.error({
      message: "Failed to fetch store",
      error: error.message,
      ip: req.clientIp,
    });

    return res.status(500).json({
      message: "Error occurred",
    });
  }
};

const getMyStore = async (req, res, next) => {
  const { id } = req.params;

  try {
    // Verify user authorization
    const user = await User.findOne({ uid: req.user.uid });
    if (!user) {
      logger.warn({
        message: "User not found",
        userId: req.user.uid,
        ip: req.clientIp,
      });
      return res.status(401).json({ message: "User not authenticated" });
    }

    const store = await Store.findById(id)
      .populate({
        path: "products",
        select: "-__v",
      })
      .lean();

    if (!store) {
      logger.warn({
        message: "Store not found",
        storeId: id,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Store not found" });
    }

    // Increment store views
    store.views += 1;
    await Store.findByIdAndUpdate(id, { views: store.views });

    res.status(200).json({ store });
  } catch (error) {
    logger.error({
      message: "Failed to fetch my store",
      error: error.message,
      ip: req.clientIp,
    });
    res.status(500).json({ message: "Error occurred", error: error.message });
    next(error);
  }
};

const SUBSCRIPTION_SCORES = {
  elite: 1000,
  diamond: 750,
  gold: 500,
  bronze: 250,
  default: 0,
};

const getAllStores = async (req, res, next) => {
  try {
    const stores = await Store.find({ status: "active" })
      .select(
        "name description images views category subdomain socialLinks storeLocation ratings ratingCount favoritesCount vendor",
      )
      .populate({
        path: "vendor",
        select: "subscriptionPlan subscriptionExpiresAt",
      })
      .lean();

    const now = new Date();

    const scoredStores = stores.map((store) => {
      const vendor = store.vendor || {};
      const isSubscriptionActive =
        vendor.subscriptionExpiresAt &&
        new Date(vendor.subscriptionExpiresAt) > now;

      const subscriptionScore = isSubscriptionActive
        ? (SUBSCRIPTION_SCORES[vendor.subscriptionPlan] ??
          SUBSCRIPTION_SCORES.default)
        : SUBSCRIPTION_SCORES.default;

      const engagementScore =
        (store.ratings || 0) * 50 +
        (store.ratingCount || 0) * 5 +
        (store.favoritesCount || 0) * 3 +
        (store.views || 0);

      return {
        ...store,
        vendor: undefined, // strip vendor from response
        score: subscriptionScore + engagementScore,
      };
    });

    scoredStores.sort((a, b) => b.score - a.score);

    await redis.set(S_CACHE_KEY, JSON.stringify(scoredStores), {
      ex: CACHE_TTL,
    });

    return res.status(200).json({ stores: scoredStores });
  } catch (error) {
    logger.error("Failed to fetch stores", error);
    return res.status(500).json({ message: "Error fetching stores" });
  }
};

// const getVendorStores = async (req, res, next) => {
//   try {
//     const user = await User.findOne({ uid: req.user.uid });
//     if (!user) {
//       logger.warn({
//         message: "User not found",
//         uid: req.user.uid,
//         ip: req.clientIp,
//       });
//       return res.status(404).json({ message: "User not found" });
//     }
//     const stores = await Store.find({
//       vendor: user._id,
//       status: { $in: ["active", "inactive", "pending"] },
//     }).select("name description images views status");
//     res.status(200).json({ stores });
//   } catch (error) {
//     logger.error({
//       message: "Failed to fetch vendor stores",
//       error: error.message,
//       ip: req.clientIp,
//     });
//     res.status(500).json({ message: "Error occurred", error: error.message });
//     next(error);
//   }
// };

const getVendorStores = async (req, res, next) => {
  try {
    const user = await User.findOne({ uid: req.user.uid });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Fetch normal stores (your original query)
    const normalStores = await Store.find({
      vendor: user._id,
      status: { $in: ["active", "inactive", "pending"] },
    })
      .select("name description images subdomain views status")
      .lean();

    // Fetch factory stores (same status filter, matching fields)
    const factoryStores = await FactoryStore.find({
      owner: user._id, // ← note: FactoryStore uses "owner", not "vendor"
      status: { $in: ["active", "inactive", "pending"] },
    })
      .select("name description images slug views status")
      .lean();

    // Combine them into one array (same shape as before)
    const allStores = [...normalStores, ...factoryStores];

    res.status(200).json({ stores: allStores });
  } catch (error) {
    logger.error({
      message: "Failed to fetch vendor stores",
      error: error.message,
      ip: req.clientIp,
    });
    res.status(500).json({ message: "Error occurred", error: error.message });
    next(error);
  }
};

const toggleStoreStatus = async (req, res, next) => {
  const { id } = req.params;
  try {
    const store = await Store.findById(id);
    if (!store) {
      logger.warn({
        message: "Store not found",
        storeId: id,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Store not found" });
    }
    if (
      store.vendor.toString() !==
        (await User.findOne({ uid: req.user.uid }))._id.toString() &&
      req.user.role !== "super-admin"
    ) {
      logger.warn({
        message: "Unauthorized to toggle store",
        storeId: id,
        userId: req.user.uid,
        ip: req.clientIp,
      });
      return res.status(403).json({ message: "Unauthorized" });
    }
    store.status = store.status === "active" ? "inactive" : "active";
    await store.save();
    logger.info({
      message: `Store ${store.status}`,
      storeId: id,
      ip: req.clientIp,
    });
    res.status(200).json({ message: `Store turned ${store.status}`, store });
  } catch (error) {
    logger.error({
      message: "Failed to toggle store status",
      error: error.message,
      ip: req.clientIp,
    });
    res.status(500).json({ message: "Error occurred", error: error.message });
    next(error);
  }
};

const toggleFactoryFavorite = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;

    const factory = await FactoryStore.findById(id);
    if (!factory) return res.status(404).json({ message: "Factory not found" });

    const isLiked = factory.favorites.includes(userId);

    if (isLiked) {
      factory.favorites = factory.favorites.filter(
        (uid) => uid.toString() !== userId.toString(),
      );
      factory.favoritesCount = Math.max(0, factory.favoritesCount - 1);
    } else {
      factory.favorites.push(userId);
      factory.favoritesCount = (factory.favoritesCount || 0) + 1;
    }

    await factory.save();

    res.status(200).json({
      success: true,
      isLiked: !isLiked,
      favoritesCount: factory.favoritesCount,
    });
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

const createProduct = async (req, res, next) => {
  const { storeId } = req.params;
  const {
    name,
    shortDescription,
    description,
    category,
    tags,
    price,
    stock,
    deliveryTypes,
    deliveryDetails,
    pickupDetails,
    minimumBuy,
    condition,
    weight,
    dimensions,
    material,
    brand,
    warranty,
    origin,
    returnPolicy,
    attributes,
    variations,
    status,
    foodSettings,
    phoneSpecs,
    isHot,
    allowDeliveryQuote,
    deliveryScope,
    allowedDeliveryStates,
  } = req.body;
  const galleryImages = req.files?.galleryImages || [];
  const variationImages = req.files?.variationImages || [];
  const variationImageIds = req.body?.variationImageIds || [];

  let uploadedGalleryImages = [];
let uploadedVariationImages = {};

  try {
    // Validate inputs
    if (!name || !category || !price || !stock || !storeId) {
      logger.warn({ message: "Missing required fields", ip: req.clientIp });
      return res.status(400).json({
        message: "Please provide name, category, price, stock, and storeId",
      });
    }

    // Validate shortDescription length
    if (shortDescription && shortDescription.length > 100) {
      return res.status(400).json({
        message: "Short description cannot exceed 100 characters",
        field: "shortDescription",
      });
    }

    if (storeId === "undefined" || !mongoose.Types.ObjectId.isValid(storeId)) {
      logger.warn({ message: "Invalid storeId", storeId, ip: req.clientIp });
      return res.status(400).json({ message: "Invalid store ID" });
    }

    const store = await Store.findById(storeId);
    if (!store) {
      logger.warn({ message: "Store not found", storeId, ip: req.clientIp });
      return res.status(404).json({ message: "Store not found" });
    }

    // NEW: Hot Product Limit Check
    if (isHot === true || isHot === "true") {
      const hotCount = await Product.countDocuments({
        store: storeId,
        isHot: true,
      });

      if (hotCount >= 5) {
        return res.status(400).json({
          message: "You can only have a maximum of 5 Hot products per store.",
        });
      }
    }

    const user = await User.findOne({ uid: req.user.uid });
    if (
      !user ||
      (store.vendor.toString() !== user._id.toString() &&
        req.user.role !== "super-admin")
    ) {
      logger.warn({
        message: "Unauthorized to add product",
        storeId,
        userId: req.user.uid,
        ip: req.clientIp,
      });
      return res.status(403).json({ message: "Unauthorized" });
    }

    // PLAN CHECK
    const totalProducts = await Product.countDocuments({
      store: { $in: user.stores || [] },
    });

    const plan = getUserPlan(user);

    if (totalProducts >= plan.maxProducts) {
      return res.status(403).json({
        message: `You have reached the maximum product limit (${plan.maxProducts === Infinity ? "unlimited" : plan.maxProducts}) for your ${plan.name} plan.`,
        upgrade: true,
        currentPlan: user.subscriptionPlan,
      });
    }

    // Validate total media (gallery + variations) ≤ 10
    const totalMedia = galleryImages.length + variationImages.length;
    if (totalMedia > 10) {
      logger.warn({
        message: "Total media exceeds limit",
        totalMedia,
        ip: req.clientIp,
      });
      return res.status(400).json({
        message: "Total media (gallery + variations) cannot exceed 30",
      });
    }

    // Validate gallery images (max 5)
    if (galleryImages.length > 5) {
      logger.warn({
        message: "Too many gallery images",
        count: galleryImages.length,
        ip: req.clientIp,
      });
      return res
        .status(400)
        .json({ message: "Maximum 5 gallery images allowed" });
    }

    // Validate video count and size
    let videoCount = 0;
    for (const file of galleryImages) {
      if (file.mimetype.startsWith("video/")) {
        videoCount++;
        if (videoCount > 2) {
          logger.warn({
            message: "Multiple videos uploaded",
            ip: req.clientIp,
          });
          return res.status(400).json({ message: "Only two video is allowed" });
        }
        if (file.size > 10 * 1024 * 1024) {
          logger.warn({
            message: "Video size exceeds 10MB",
            size: file.size,
            ip: req.clientIp,
          });
          return res.status(400).json({ message: "Video must be ≤ 10MB" });
        }
      }
    }

    // Parse JSON fields
    const parsedDeliveryTypes = deliveryTypes ? JSON.parse(deliveryTypes) : [];
    const parsedDeliveryDetails = deliveryDetails
      ? JSON.parse(deliveryDetails)
      : {};
    // ✅ MIGRATE OLD FEE TO BASEFEE
    Object.keys(parsedDeliveryDetails).forEach((state) => {
      if (
        parsedDeliveryDetails[state].fee !== undefined &&
        !parsedDeliveryDetails[state].baseFee
      ) {
        parsedDeliveryDetails[state].baseFee = parsedDeliveryDetails[state].fee;
        delete parsedDeliveryDetails[state].fee;
      }
    });
    const parsedPickupDetails = pickupDetails ? JSON.parse(pickupDetails) : {};
    const parsedAttributes = attributes ? JSON.parse(attributes) : [];
    const parsedVariations = variations ? JSON.parse(variations) : [];
    const parsedTags = tags ? tags.split(",").map((tag) => tag.trim()) : [];

    // Validate at least one image (gallery or variation)
    if (galleryImages.length === 0 && variationImages.length === 0) {
      logger.warn({ message: "No images provided", ip: req.clientIp });
      return res.status(400).json({
        message: "At least one image (gallery or variation) is required",
      });
    }

    // Validate variations stock
    const variationStockSum = parsedVariations.reduce(
      (sum, v) => sum + (parseInt(v.stock) || 0),
      0,
    );
    if (parsedVariations.length > 0 && variationStockSum > parseInt(stock)) {
      logger.warn({
        message: "Variation stock exceeds total stock",
        variationStockSum,
        totalStock: stock,
        ip: req.clientIp,
      });
      return res
        .status(400)
        .json({ message: "Sum of variation stock cannot exceed total stock" });
    }

    // Sanitize duplicate images (prioritize variation images)
    const variationImageFiles = variationImages.map((file) => ({
      name: file.originalname,
      size: file.size,
    }));
    const uniqueGalleryImages = galleryImages.filter((file) => {
      const isDuplicate = variationImageFiles.some(
        (v) => v.name === file.originalname && v.size === file.size,
      );
      return !isDuplicate;
    });

    // Upload gallery images
     uploadedGalleryImages = await Promise.all(
      uniqueGalleryImages.map(async (file) => {
        if (!file || !file.path) {
          throw new Error(
            `Invalid file path for ${file?.originalname || "unknown file"}`,
          );
        }
        const folder = file.mimetype.startsWith("video/")
          ? "ecom/product_videos"
          : "ecom/products";
        return await uploadMedia(file.path, folder, file.mimetype, {
          resource_type: file.mimetype.startsWith("video/") ? "video" : "image",
          transformation: file.mimetype.startsWith("image/")
            ? [{ width: 800, height: 800, crop: "fill", format: "webp" }]
            : [],
        });
      }),
    );

    // Upload variation images and map to variation IDs
    // const uploadedVariationImages = {};
    // await Promise.all(
    //   variationImages.map(async (file, index) => {
    //     if (!file || !file.path) {
    //       throw new Error(`Invalid file path for variation image ${index}`);
    //     }
    //     const variationId = variationImageIds[index];
    //     if (!variationId) {
    //       throw new Error(
    //         `No variation ID provided for variation image ${index}`
    //       );
    //     }
    //     uploadedVariationImages[variationId] = await uploadImage(
    //       file.path,
    //       "ecom/products",
    //       file.mimetype,
    //       {
    //         transformation: [
    //           { width: 800, height: 800, crop: "fill", format: "webp" },
    //         ],
    //       }
    //     )
    //   })
    // );

    // === FIXED: Support Group Image Sharing (Deduplication) ==
    uploadedVariationImages = {};

    if (variationImages.length > 0) {
      // Step 1: Upload only unique files
      const fileSignatureMap = new Map(); // signature → file

      variationImages.forEach((file) => {
        if (file && file.path) {
          const signature = `${file.originalname}-${file.size}`;
          if (!fileSignatureMap.has(signature)) {
            fileSignatureMap.set(signature, file);
          }
        }
      });

      // Step 2: Upload unique files
      const uploadPromises = Array.from(fileSignatureMap.values()).map(
        async (file) => {
          const uploadedUrl = await uploadMedia(
            file.path,
            "ecom/products",
            file.mimetype,
            {
              transformation: [
                { width: 800, height: 800, crop: "fill", format: "webp" },
              ],
            },
          );
          return { file, uploadedUrl };
        },
      );

      const uploadedResults = await Promise.all(uploadPromises);

      // Step 3: Map uploaded URLs to ALL matching variation IDs
      uploadedResults.forEach(({ file, uploadedUrl }) => {
        const signature = `${file.originalname}-${file.size}`;

        variationImages.forEach((f, index) => {
          if (
            `${f.originalname}-${f.size}` === signature &&
            variationImageIds[index]
          ) {
            uploadedVariationImages[variationImageIds[index]] = uploadedUrl;
          }
        });
      });
    }

    // Prepare variations with uploaded images
    const finalVariations = parsedVariations.map((v) => ({
      ...v,
      image: uploadedVariationImages[v.id] || null,
    }));

    // Create product
    const product = new Product({
      name,
      shortDescription,
      description,
      category,
      tags: parsedTags,
      price: parseFloat(price),
      stock: parseInt(stock),
      galleryImages: uploadedGalleryImages,
      variations: finalVariations,
      deliveryTypes: parsedDeliveryTypes,
      deliveryDetails: parsedDeliveryDetails,
      pickupDetails: parsedPickupDetails,
      allowDeliveryQuote:
        allowDeliveryQuote === "true" || allowDeliveryQuote === true,
      minimumBuy: parseInt(minimumBuy) || 1,
      condition: condition || undefined,
      weight: parseFloat(weight) || 0,
      dimensions,
      material,
      brand,
      warranty,
      origin,
      returnPolicy,
      attributes: parsedAttributes,
      foodSettings: foodSettings ? JSON.parse(foodSettings) : undefined,
      phoneSpecs: phoneSpecs ? JSON.parse(phoneSpecs) : {},
      isHot: isHot === true || isHot === "true",
      store: storeId,
      status: "active",
      deliveryScope: deliveryScope || "nationwide",
      allowedDeliveryStates: allowedDeliveryStates
        ? JSON.parse(allowedDeliveryStates)
        : [],
    });

    await product.save();
    await redis.del("products:ranked:v1");
    await Store.findByIdAndUpdate(storeId, {
      $push: { products: product._id },
    });
    return res
      .status(201)
      .json({ message: "Product created successfully", product });
  } catch (error) {
    logger.error({
      message: "Product creation failed",
      error: error.message,
      ip: req.clientIp,
    });

    // Clean up any uploaded media
    const allUploadedUrls = [
      ...(uploadedGalleryImages || []),
      ...Object.values(uploadedVariationImages || {}),
    ].filter(Boolean);

    if (allUploadedUrls.length > 0) {
      await deleteCloudinaryMedia(allUploadedUrls);
    }

    return res
      .status(500)
      .json({ message: "Error occurred", error: error.message });
  }
};

const getProduct = async (req, res, next) => {
  const { id } = req.params;

  try {
    const product = await Product.findById(id).lean();
    if (!product) {
      logger.warn({
        message: "Product not found",
        productId: id,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Product not found" });
    }

    const store = await Store.findById(product.store).lean();
    if (!store) {
      logger.warn({
        message: "Store not found",
        storeId: product.store,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Store not found" });
    }

    // Fetch similar products (same category, excluding current product)
    const similarProducts = await Product.find({
      category: product.category,
      _id: { $ne: id },
      status: "active",
    })
      .limit(4)
      .select("name price galleryImages variations")
      .lean();

    // Transform similar products to include first available image
    const formattedSimilarProducts = similarProducts.map((p) => ({
      id: p._id,
      title: p.name,
      price: p.price,
      img:
        p.galleryImages?.[0] ||
        p.variations?.find((v) => v.image)?.image ||
        "/images/placeholder.jpg",
    }));

    // Transform product to include store details
    const response = {
      product: {
        ...product,
        store: {
          id: store._id,
          name: store.name,
          url: `/store/${store._id}`,
        },
      },
      similarProducts: formattedSimilarProducts,
    };

    res.status(200).json(response);
  } catch (error) {
    logger.error({
      message: "Failed to fetch product",
      error: error.message,
      ip: req.clientIp,
    });
    res.status(500).json({ message: "Error occurred", error: error.message });
    next(error);
  }
};

const getProductBySlug = async (req, res, next) => {
  const { value } = req.params;

  try {
    let product;

    // Extract possible ObjectId from slug (last part after "-")
    const parts = value.split("-");
    const possibleId = parts[parts.length - 1];

    if (mongoose.Types.ObjectId.isValid(possibleId)) {
      product = await Product.findById(possibleId)
        .populate({
          path: "store",
          select: "name subdomain _id vendor socialLinks",
          populate: {
            path: "vendor",
            select: "phoneNumber",
          },
        })
        .lean();
    }

    if (!product || product.status !== "active") {
      return res.status(404).json({ message: "Product not found" });
    }

    // Fetch store details (already populated, but ensure we have it)
    const store = product.store;

    // Calculate totalSold for this single product
    const salesAggregation = await Order.aggregate([
      {
        $match: {
          status: { $in: ["delivered", "completed"] },
          "items.productId": product._id,
        },
      },
      { $unwind: "$items" },
      {
        $match: {
          "items.productId": product._id,
        },
      },
      {
        $group: {
          _id: null,
          totalSold: { $sum: "$items.quantity" },
        },
      },
    ]);

    // const totalSold =
    //   salesAggregation.length > 0 ? salesAggregation[0].totalSold : 0;

    const realSold =
      salesAggregation.length > 0 ? salesAggregation[0].totalSold : 0;
    const fakeSold = product.fakeSold || 0;
    const displayedSold = realSold + fakeSold;

    // Transform gallery images and variations (same as getAllProducts)
    const transformedProduct = {
      ...product,
      slug: buildProductSlug(product),
      //  totalSold,
      totalSold: displayedSold, // ← NEW: Total units sold(real + fake)
      realSold,
      fakeSold,
      store: {
        id: store._id,
        name: store.name,
        url: `/store/${store.subdomain}`,
        vendor: store.vendor?._id || store.vendor,
        whatsapp: store.socialLinks?.whatsapp
          ? store.socialLinks.whatsapp.replace(/^wa\.me\//i, "")
          : null,
      },
      galleryImages:
        product.galleryImages?.map((img) =>
          typeof img === "string" ? img : img.secure_url || img.url,
        ) || [],
      variations:
        product.variations?.map((v) => ({
          ...v,
          image: v.image
            ? typeof v.image === "string"
              ? v.image
              : v.image.secure_url || v.image.url
            : null,
        })) || [],
    };

    // SIMILAR PRODUCTS
    const similarProducts = await Product.find({
      _id: { $ne: product._id },
      status: "active",
      // Strong filters first
      $or: [
        { category: product.category },
        { tags: { $in: product.tags || [] } }, // Shared tags
      ],
    })
      .select(
        "name shortDescription price slug category tags galleryImages variations",
      )
      .limit(20) // Fetch more candidates (client will filter further)
      .lean();
    const transformedSimilar = similarProducts.map((p) => ({
      _id: p._id, // Better to use _id
      id: p._id,
      slug: buildProductSlug(p),
      name: p.name, // Use "name" consistently
      title: p.name,
      shortDescription: p.shortDescription,
      price: p.price,
      category: p.category,
      tags: p.tags || [],
      img:
        p.galleryImages?.[0]?.secure_url ||
        p.galleryImages?.[0] ||
        p.variations?.find((v) => v.image)?.image?.secure_url ||
        p.variations?.find((v) => v.image)?.image ||
        "/images/placeholder.jpg",
    }));

    res.status(200).json({
      product: transformedProduct,
      similarProducts: transformedSimilar,
    });
  } catch (error) {
    logger.error({
      message: "Failed to fetch product by slug",
      error: error.message,
      slug: value,
    });
    next(error);
  }
};

const getAllProducts = async (req, res) => {
  try {
    const cached = await redis.get(CACHE_KEY);
    if (cached) {
      return res.json({ products: cached, cached: true });
    }

    const products = await Product.find({
      status: "active",
      // stock: { $gt: 0 },
    })
      .populate("store", "name subdomain _id storeLocation")
      .select(
        "name price stock galleryImages variations category store avgRating fakeSold reviewCount allowDeliveryQuote deliveryScope allowedDeliveryStates createdAt foodSettings deliveryDetails isHot",
      )
      .lean();

    if (!products.length) {
      return res.json({ products: [] });
    }

    // Convert deliveryDetails Map → plain object safely
    const normalizedProducts = products.map((p) => ({
      ...p,
      deliveryDetails: p.deliveryDetails
        ? p.deliveryDetails instanceof Map
          ? Object.fromEntries(p.deliveryDetails.entries())
          : typeof p.deliveryDetails === "object"
            ? p.deliveryDetails
            : {}
        : {},
    }));

    const productIds = normalizedProducts.map((p) => p._id);

    // Sales aggregation (unchanged)
    const salesAggregation = await Order.aggregate([
      {
        $match: {
          status: { $in: ["delivered", "completed"] },
          "items.productId": { $in: productIds },
        },
      },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.productId",
          totalSold: { $sum: "$items.quantity" },
        },
      },
    ]);

    const salesMap = {};
    salesAggregation.forEach((s) => {
      salesMap[s._id.toString()] = s.totalSold;
    });

    const rankedProducts = normalizedProducts
      .map((p) => {
        // const totalSold = salesMap[p._id.toString()] || 0;

        // fake sold and real sold
        const realSold = salesMap[p._id.toString()] || 0;
        const fakeSold = p.fakeSold || 0;
        const displayedSold = realSold + fakeSold;

        const avgRating = Number(p.avgRating || 0);
        const reviewCount = Number(p.reviewCount || 0);
        const createdAt = p.createdAt ? new Date(p.createdAt) : new Date();

        const daysOld = (Date.now() - createdAt) / 86400000;

        // const salesScore = totalSold * 8;
        const salesScore = displayedSold * 8;
        const ratingScore = avgRating * 10;
        const reviewScore = Math.log10(reviewCount + 1) * 5;
        const freshnessScore = Math.max(0, 7 - daysOld);

        const score = salesScore + ratingScore + reviewScore + freshnessScore;

        return {
          _id: p._id,
          name: p.name,
          price: p.price,
          stock: p.stock,
          store: p.store,
          avgRating,
          category: p.category,
          reviewCount,
          // totalSold,
          totalSold: displayedSold,
          realSold,
          fakeSold,
          score,
          slug: buildProductSlug(p),
          galleryImages: resolveGalleryImages(p),
          foodSettings: p.foodSettings || null,
          deliveryDetails: p.deliveryDetails,
          isHot: p.isHot || false,
        };
      })
      .sort((a, b) => b.score - a.score);

    await redis.set(CACHE_KEY, rankedProducts, { ex: CACHE_TTL });

    res.json({ products: rankedProducts, cached: false });
  } catch (error) {
    logger.error({
      message: "Failed to fetch ranked products",
      error: error.message,
      stack: error.stack,
    });
    res.status(500).json({ message: "Error occurred" });
  }
};

const getNewArrivals = async (req, res) => {
  try {
    // Get limit from query params (e.g., ?limit=15)
    let limit = parseInt(req.query.limit, 10);

    // Validate and set boundaries
    if (isNaN(limit) || limit <= 0) {
      limit = 15; // default: industry standard
    } else if (limit > 100) {
      limit = 100; // hard cap to prevent abuse or heavy queries
    }

    // Optional: Create unique cache key based on limit
    // This ensures different limits don't share the same cache
    const cacheKey = `new_arrivals_${limit}`;

    // 1️⃣ Try cache first
    const cached = await redis.get(cacheKey);
    if (cached) {
      // Note: we parse only if needed; here we assume we stored the array directly
      // If you stored JSON string, use JSON.parse(cached)
      return res.json({ products: cached, cached: true });
    }

    // 2️⃣ Fetch newest active, in-stock, non-food products
    const products = await Product.find({
      status: "active",
      stock: { $gt: 0 },
      category: { $ne: "food" },
    })
      .populate("store", "name subdomain _id")
      .select("name price slug galleryImages variations createdAt store")
      .sort({ createdAt: -1 })
      .limit(limit) // Now dynamic!
      .lean();

    if (!products.length) {
      return res.json({ products: [] });
    }

    // 3️⃣ Transform to lightweight response
    const transformed = products.map((p) => {
      const gallery =
        p.galleryImages?.map((img) =>
          typeof img === "string" ? img : img?.secure_url || img?.url,
        ) || [];

      const variationImage =
        p.variations
          ?.map((v) =>
            typeof v.image === "string"
              ? v.image
              : v.image?.secure_url || v.image?.url,
          )
          .find(Boolean) || null;

      return {
        _id: p._id,
        name: p.name,
        category: p.category,
        price: p.price,
        slug: buildProductSlug(p),
        store: p.store
          ? {
              _id: p.store._id,
              name: p.store.name || "Vendor",
              subdomain: p.store.subdomain || p.store._id,
            }
          : null,
        galleryImages:
          gallery.length > 0 ? gallery : variationImage ? [variationImage] : [],
      };
    });

    // 4️⃣ Cache the result (using the dynamic key)
    await redis.set(cacheKey, transformed, {
      ex: CACHE_TTL, // e.g., 10 minutes
    });

    res.json({ products: transformed, cached: false });
  } catch (error) {
    logger.error({
      message: "Failed to fetch new arrivals",
      error: error.message,
      stack: error.stack,
    });
    res.status(500).json({ message: "Error occurred" });
  }
};

const updateProduct = async (req, res, next) => {
  const { id } = req.params;
  const {
    name,
    shortDescription,
    description,
    category,
    tags,
    price,
    stock,
    deliveryTypes,
    deliveryDetails,
    pickupDetails,
    minimumBuy,
    condition,
    weight,
    dimensions,
    material,
    brand,
    warranty,
    origin,
    returnPolicy,
    attributes,
    variations,
    status,
    existingImages,
    foodSettings,
    phoneSpecs,
    isHot,
    allowDeliveryQuote,
    deliveryScope,
    allowedDeliveryStates,
  } = req.body;

  const galleryImages = req.files?.galleryImages || [];
  const variationImages = req.files?.variationImages || [];

  // Handle both array or single field format for variationImageIds
  const variationImageIds = Array.isArray(req.body.variationImageIds)
    ? req.body.variationImageIds
    : req.body["variationImageIds[]"]
      ? Array.isArray(req.body["variationImageIds[]"])
        ? req.body["variationImageIds[]"]
        : [req.body["variationImageIds[]"]]
      : [];

  try {
    // Basic validations
    if (!name || !category || !price || !stock) {
      return res
        .status(400)
        .json({ message: "Please provide name, category, price, and stock" });
    }

    const product = await Product.findById(id);
    if (!product) return res.status(404).json({ message: "Product not found" });

    const store = await Store.findById(product.store);
    if (!store) return res.status(404).json({ message: "Store not found" });

    // Hot Product Limit Check (only when turning ON)
    if ((isHot === true || isHot === "true") && !product.isHot) {
      const hotCount = await Product.countDocuments({
        store: product.store,
        isHot: true,
      });

      if (hotCount >= 5) {
        return res.status(400).json({
          message: "You can only have a maximum of 5 Hot products per store.",
        });
      }
    }

    const user = await User.findOne({ uid: req.user.uid });
    if (
      !user ||
      (store.vendor.toString() !== user._id.toString() &&
        req.user.role !== "super-admin")
    ) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    // Parse incoming JSON fields safely
    const parsedDeliveryTypes = deliveryTypes ? JSON.parse(deliveryTypes) : [];
    const parsedDeliveryDetails = deliveryDetails
      ? JSON.parse(deliveryDetails)
      : {};
    const parsedPickupDetails = pickupDetails ? JSON.parse(pickupDetails) : {};
    const parsedAttributes = attributes ? JSON.parse(attributes) : [];
    const parsedVariations = variations ? JSON.parse(variations) : [];
    const parsedTags = tags ? tags.split(",").map((t) => t.trim()) : [];
    // const parsedExistingImages = existingImages
    //   ? JSON.parse(existingImages)
    //   : [];
    let parsedExistingImages = [];
    if (existingImages) {
      try {
        const parsed = JSON.parse(existingImages);
        parsedExistingImages = Array.isArray(parsed) ? parsed : [];
      } catch (e) {
        parsedExistingImages = [];
      }
    }
    const parseFoodSettings = foodSettings ? JSON.parse(foodSettings) : [];

    // Validate image limits
    const totalMedia =
      parsedExistingImages.length +
      galleryImages.length +
      variationImages.length;
    if (totalMedia > 10) {
      return res.status(400).json({
        message: "Total media (gallery + variations) cannot exceed 10",
      });
    }

    // Upload new gallery images to Cloudinary
    // const uploadedGalleryImages = await Promise.all(
    //   galleryImages.map(async (file) => {
    //     if (!file || !file.path)
    //       throw new Error(`Invalid file path for ${file.originalname}`);
    //     const folder = file.mimetype.startsWith("video/")
    //       ? "ecom/product_videos"
    //       : "ecom/products";
    //     return await uploadImage(file.path, folder, {
    //       resource_type: file.mimetype.startsWith("video/") ? "video" : "image",
    //       transformation: file.mimetype.startsWith("image/")
    //         ? [{ width: 800, height: 800, crop: "fill", format: "webp" }]
    //         : [],
    //     });
    //   })
    // );

    // === SAFE MEDIA UPLOAD SECTION ===
    const uploadedGalleryImages = await Promise.all(
      galleryImages
        .filter((file) => file && file.path) // Only real files
        .map(async (file) => {
          const isVideo = file.mimetype && file.mimetype.startsWith("video/");
          const folder = isVideo ? "ecom/product_videos" : "ecom/products";

          return await uploadMedia(file.path, folder, file.mimetype || "", {
            resource_type: isVideo ? "video" : "image",
            transformation: !isVideo
              ? [{ width: 800, height: 800, crop: "fill", format: "webp" }]
              : [],
          });
        }),
    );

    // ====================== FIXED VARIATION IMAGE HANDLING ======================
    // const uploadedVariationImages = {};

    // if (variationImages.length > 0) {
    //   // Step 1: Group by file signature to avoid duplicate uploads
    //   const fileSignatureMap = new Map(); // signature → file

    //   variationImages.forEach((file) => {
    //     if (file && file.path) {
    //       const signature = `${file.originalname}-${file.size}`;
    //       if (!fileSignatureMap.has(signature)) {
    //         fileSignatureMap.set(signature, file);
    //       }
    //     }
    //   });

    //   // Step 2: Upload only unique files
    //   const uploadPromises = Array.from(fileSignatureMap.values()).map(async (file) => {
    //     const uploadedUrl = await uploadImage(
    //       file.path,
    //       "ecom/products",
    //       file.mimetype,
    //       {
    //         transformation: [
    //           { width: 800, height: 800, crop: "fill", format: "webp" },
    //         ],
    //       }
    //     );
    //     return { file, uploadedUrl };
    //   });

    //   const uploadedResults = await Promise.all(uploadPromises);

    //   // Step 3: Map uploaded URLs to ALL corresponding variation IDs
    //   uploadedResults.forEach(({ file, uploadedUrl }) => {
    //     const signature = `${file.originalname}-${file.size}`;

    //     variationImages.forEach((f, index) => {
    //       if (
    //         `${f.originalname}-${f.size}` === signature &&
    //         variationImageIds[index]
    //       ) {
    //         uploadedVariationImages[variationImageIds[index]] = uploadedUrl;
    //       }
    //     });
    //   });
    // }

    // Variation Images - Safe handling
    const uploadedVariationImages = {};

    if (variationImages.length > 0) {
      const fileSignatureMap = new Map();

      variationImages.forEach((file) => {
        if (file && file.path) {
          const signature = `${file.originalname}-${file.size}`;
          if (!fileSignatureMap.has(signature)) {
            fileSignatureMap.set(signature, file);
          }
        }
      });

      const uploadPromises = Array.from(fileSignatureMap.values()).map(
        async (file) => {
          const isVideo = file.mimetype && file.mimetype.startsWith("video/");
          const uploadedUrl = await uploadMedia(
            file.path,
            "ecom/products",
            file.mimetype || "",
            {
              transformation: !isVideo
                ? [{ width: 800, height: 800, crop: "fill", format: "webp" }]
                : [],
            },
          );
          return { file, uploadedUrl };
        },
      );

      const uploadedResults = await Promise.all(uploadPromises);
      uploadedResults.forEach(({ file, uploadedUrl }) => {
        const signature = `${file.originalname}-${file.size}`;
        variationImages.forEach((f, index) => {
          if (
            `${f.originalname}-${f.size}` === signature &&
            variationImageIds[index]
          ) {
            uploadedVariationImages[variationImageIds[index]] = uploadedUrl;
          }
        });
      });
    }

    // Merge variations with uploaded image URLs
    const finalVariations = parsedVariations.map((v) => ({
      ...v,
      image:
        uploadedVariationImages[v.id] ||
        (v.image && !v.image.startsWith("blob:") ? v.image : null), // remove blob URLs
    }));

    // Remove any blob: URLs from existing gallery images
    const cleanedExistingImages = parsedExistingImages.filter(
      (url) => typeof url === "string" && !url.startsWith("blob:"),
    );

    // Update the product with all clean data
    product.name = name;
    product.shortDescription = shortDescription;
    product.description = description;
    product.category = category;
    product.tags = parsedTags;
    product.price = parseFloat(price);
    product.stock = parseInt(stock);
    product.galleryImages = [
      ...cleanedExistingImages,
      ...uploadedGalleryImages,
    ];
    product.variations = finalVariations;
    product.deliveryTypes = parsedDeliveryTypes;
    product.deliveryDetails = parsedDeliveryDetails;
    product.pickupDetails = parsedPickupDetails;
    product.minimumBuy = parseInt(minimumBuy) || 1;
    product.isHot = isHot === true || isHot === "true";
    product.condition = condition || undefined;
    product.weight = parseFloat(weight) || 0;
    product.dimensions = dimensions;
    product.material = material;
    product.brand = brand;
    product.warranty = warranty;
    product.origin = origin;
    product.returnPolicy = returnPolicy;
    product.attributes = parsedAttributes;
    product.foodSettings = parseFoodSettings;
    product.phoneSpecs = phoneSpecs
      ? JSON.parse(phoneSpecs)
      : product.phoneSpecs || {};
    product.status = "active";

    await product.save();
    await redis.del("products:ranked:v1");

    return res.status(200).json({
      message: "Product updated successfully",
      product,
    });
  } catch (error) {
    logger.error({
      message: "Product update failed",
      error: error.message,
      ip: req.clientIp,
    });
    return res
      .status(500)
      .json({ message: "Error occurred", error: error.message });
  }
};

const toggleProductStatus = async (req, res, next) => {
  const { id } = req.params;
  try {
    const product = await Product.findById(id);
    if (!product) {
      logger.warn({
        message: "Product not found",
        productId: id,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Product not found" });
    }
    const store = await Store.findById(product.store);
    if (
      store.vendor.toString() !==
        (await User.findOne({ uid: req.user.uid }))._id.toString() &&
      req.user.role !== "super-admin"
    ) {
      logger.warn({
        message: "Unauthorized to toggle product",
        productId: id,
        userId: req.user.uid,
        ip: req.clientIp,
      });
      return res.status(403).json({ message: "Unauthorized" });
    }
    product.status = product.status === "active" ? "inactive" : "active";
    await product.save();
    logger.info({
      message: `Product ${product.status}`,
      productId: id,
      ip: req.clientIp,
    });
    res
      .status(200)
      .json({ message: `Product turned ${product.status}`, product });
  } catch (error) {
    logger.error({
      message: "Failed to toggle product status",
      error: error.message,
      ip: req.clientIp,
    });
    res.status(500).json({ message: "Error occurred", error: error.message });
    next(error);
  }
};

const deleteProduct = async (req, res, next) => {
  const { id } = req.params;
  try {
    const product = await Product.findById(id);
    if (!product) {
      logger.warn({
        message: "Product not found",
        productId: id,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Product not found" });
    }
    const store = await Store.findById(product.store);
    if (
      store.vendor.toString() !==
        (await User.findOne({ uid: req.user.uid }))._id.toString() &&
      req.user.role !== "super-admin"
    ) {
      logger.warn({
        message: "Unauthorized to delete product",
        productId: id,
        userId: req.user.uid,
        ip: req.clientIp,
      });
      return res.status(403).json({ message: "Unauthorized" });
    }
    // Collect images + videos
    const mediaToDelete = [
      ...(product.galleryImages || []),
      ...(product.variations?.map((v) => v.image).filter(Boolean) || []),
    ];
    await Product.findByIdAndDelete(id);
    await redis.del("products:ranked:v1");
    await Store.findByIdAndUpdate(product.store, { $pull: { products: id } });
    if (mediaToDelete.length > 0) {
      await deleteCloudinaryMedia(mediaToDelete);
    }

    res.status(200).json({ message: "Product deleted successfully" });
  } catch (error) {
    logger.error({
      message: "Failed to delete product",
      error: error.message,
      ip: req.clientIp,
    });
    res.status(500).json({ message: "Error occurred", error: error.message });
    next(error);
  }
};

const updateStore = async (req, res, next) => {
  const { id } = req.params;
  const { name, description, address, subdomain, socialLinks, state, lgas } =
    req.body;
  const images = req.files;

  const parsedLgas = lgas ? JSON.parse(lgas) : undefined;

  try {
    const store = await Store.findById(id);
    if (!store) {
      logger.warn({
        message: "Store not found",
        storeId: id,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Store not found" });
    }
    if (
      store.vendor.toString() !==
        (await User.findOne({ uid: req.user.uid }))._id.toString() &&
      req.user.role !== "super-admin"
    ) {
      logger.warn({
        message: "Unauthorized to update store",
        storeId: id,
        userId: req.user.uid,
        ip: req.clientIp,
      });
      return res.status(403).json({ message: "Unauthorized" });
    }

    if (name) store.name = name;
    if (description) store.description = description;
    if (subdomain) {
      const subdomainRegex = /^[a-zA-Z0-9-]+$/;
      if (!subdomainRegex.test(subdomain)) {
        logger.warn({
          message: "Invalid subdomain format",
          subdomain,
          ip: req.clientIp,
        });
        return res
          .status(400)
          .json({ message: "Subdomain must be alphanumeric with hyphens" });
      }
      const existingStore = await Store.findOne({
        subdomain,
        _id: { $ne: id },
      });
      if (existingStore) {
        logger.warn({
          message: "Subdomain already taken",
          subdomain,
          ip: req.clientIp,
        });
        return res.status(400).json({ message: "Subdomain already taken" });
      }
      store.subdomain = subdomain.toLowerCase();
    }
    if (socialLinks) store.socialLinks = JSON.parse(socialLinks);

    // Update storeLocation if any field is provided
    if (state || parsedLgas !== undefined || address) {
      store.storeLocation = {
        state: state || store.storeLocation.state,
        lgas: parsedLgas !== undefined ? parsedLgas : store.storeLocation.lgas,
        address: address || store.storeLocation.address,
      };
    }

    if (images && Array.isArray(images) && images.length > 0) {
      const uploadedImages = await Promise.all(
        images.map(async (file) => {
          if (!file || !file.path || typeof file.path !== "string") {
            throw new Error(
              `Invalid or missing file path for ${
                file?.originalname || "unknown file"
              }`,
            );
          }
          console.log("Uploading file:", file.path);
          return await uploadMedia(file.path, "ecom/stores");
        }),
      );
      store.images = uploadedImages;
    }

    await store.save();
    await redis.del("stores:ranked:v1");
    logger.info({ message: "Store updated", storeId: id, ip: req.clientIp });
    return res
      .status(200)
      .json({ message: "Store updated successfully", store });
  } catch (error) {
    logger.error({
      message: "Failed to update store",
      error: error.message,
      ip: req.clientIp,
    });
    return res
      .status(500)
      .json({ message: "Error occurred", error: error.message });
  }
};

const deleteStore = async (req, res, next) => {
  const { id } = req.params;
  try {
    const store = await Store.findById(id);
    if (!store) {
      logger.warn({
        message: "Store not found",
        storeId: id,
        ip: req.clientIp,
      });
      return res.status(404).json({ message: "Store not found" });
    }
    if (
      store.vendor.toString() !==
        (await User.findOne({ uid: req.user.uid }))._id.toString() &&
      req.user.role !== "super-admin"
    ) {
      logger.warn({
        message: "Unauthorized to delete store",
        storeId: id,
        userId: req.user.uid,
        ip: req.clientIp,
      });
      return res.status(403).json({ message: "Unauthorized" });
    }

    if (store.images?.length > 0) {
      await deleteCloudinaryMedia(store.images);
    }

    // Product media (from all products in this store)
    const products = await Product.find({ store: id });
    for (const product of products) {
      const productMedia = [
        ...(product.galleryImages || []),
        ...(product.variations?.map((v) => v.image).filter(Boolean) || []),
      ];
      if (productMedia.length > 0) {
        await deleteCloudinaryMedia(productMedia);
      }
    }

    await Product.deleteMany({ store: id });
    await Store.findByIdAndDelete(id);
    await User.findOneAndUpdate(
      { _id: store.vendor },
      { $pull: { stores: id } },
    );

    await redis.del("stores:ranked:v1");

    return res.status(200).json({ message: "Store deleted successfully" });
  } catch (error) {
    logger.error({
      message: "Failed to delete store",
      error: error.message,
      ip: req.clientIp,
    });
    return res
      .status(500)
      .json({ message: "Error occurred", error: error.message });
  }
};

// NEW
const getVendorAllStores = async (req, res) => {
  try {
    const userId = req.user._id;

    const [normalStores, factoryStores] = await Promise.all([
      Store.find({ owner: userId, status: "active" })
        .select("name slug description images location whatsapp")
        .lean(),
      FactoryStore.find({ owner: userId, status: "active" })
        .select("name slug description images location whatsapp")
        .lean(),
    ]);

    const allStores = [
      ...normalStores.map((s) => ({
        ...s,
        type: "normal",
        _id: s._id.toString(),
      })),
      ...factoryStores.map((s) => ({
        ...s,
        type: "factory",
        _id: s._id.toString(),
      })),
    ];

    res.json({ stores: allStores });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to fetch stores" });
  }
};

// ── NEW: Unified endpoint for vendor's own products (normal + factory) ──
getVendorAllProducts = async (req, res) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const vendorId = req.user._id;
    const storeId = req.query.storeId; // optional filter

    // 1. Build queries (use .find() objects)
    let normalQuery = {
      status: "active",
    };

    let factoryQuery = {
      status: "active",
    };

    // If storeId is provided → filter to that store/factoryStore
    if (storeId && mongoose.Types.ObjectId.isValid(storeId)) {
      normalQuery.store = storeId;
      factoryQuery.factoryStore = storeId;
    } else {
      // Otherwise fetch all stores/factory stores owned by vendor
      const vendorNormalStoreIds = await Store.find({
        vendor: vendorId,
      }).distinct("_id");
      const vendorFactoryStoreIds = await FactoryStore.find({
        owner: vendorId,
      }).distinct("_id");

      normalQuery.store = { $in: vendorNormalStoreIds };
      factoryQuery.factoryStore = { $in: vendorFactoryStoreIds };
    }

    // 2. Execute queries
    const normalProducts = await Product.find(normalQuery)
      .select(
        "name price galleryImages stock variations category avgRating reviewCount",
      )
      .populate("store", "name _id")
      .lean();

    const factoryProducts = await FactoryProduct.find(factoryQuery)
      .select(
        "name description galleryImages stockQuantity minOrderQuantity totalSold avgRating reviewCount",
      )
      .populate("factoryStore", "name _id")
      .lean();

    // 3. Normalize + unify
    const unifiedProducts = [
      ...normalProducts.map((p) => ({
        _id: p._id.toString(),
        type: "normal",
        name: p.name,
        storeId: p.store?._id?.toString(),
        storeName: p.store?.name,
        galleryImages: p.galleryImages || [],
        price: p.price,
        stock: p.stock,
      })),
      ...factoryProducts.map((p) => ({
        _id: p._id.toString(),
        type: "factory",
        name: p.name,
        storeId: p.factoryStore?._id?.toString(),
        storeName: p.factoryStore?.name,
        galleryImages: p.galleryImages || [],
        price: null,
        stock: p.stockQuantity,
        minOrderQuantity: p.minOrderQuantity,
      })),
    ];

    // Sort alphabetically
    unifiedProducts.sort((a, b) => a.name.localeCompare(b.name));

    res.status(200).json({
      products: unifiedProducts,
      count: unifiedProducts.length,
    });
  } catch (error) {
    console.error("getVendorAllProducts error:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// helper to get current real sold
//   async function getRealSold(productId) {
//   const agg = await Order.aggregate([
//     { $match: { "items.productId": productId, status: { $in: ["delivered", "completed"] } } },
//     { $unwind: "$items" },
//     { $match: { "items.productId": productId } },
//     { $group: { _id: null, total: { $sum: "$items.quantity" } } }
//   ]);
//   return agg[0]?.total || 0;
// }

// helper to get current real sold – now supports both Product and FactoryProduct
async function getRealSold(itemId, type = "product") {
  let matchField;
  if (type === "factoryProduct") {
    matchField = "items.factoryProductId";
  } else {
    matchField = "items.productId";
  }

  const agg = await Order.aggregate([
    {
      $match: {
        [matchField]: itemId,
        status: { $in: ["delivered", "completed"] },
      },
    },
    { $unwind: "$items" },
    { $match: { [matchField]: itemId } },
    { $group: { _id: null, total: { $sum: "$items.quantity" } } },
  ]);

  return agg[0]?.total || 0;
}

// ADMIN: Adjust fake sold count (super-admin only) – supports Product & FactoryProduct
const adjustFakeSold = async (req, res) => {
  if (req.user.role !== "super-admin") {
    return res.status(403).json({ message: "Forbidden: Super admin only" });
  }

  const { itemId } = req.params;
  const { adjustment, type = "product" } = req.body; // type: 'product' | 'factoryProduct'

  // Validation
  if (!itemId) {
    return res
      .status(400)
      .json({ message: "itemId is required in URL params" });
  }
  if (typeof adjustment !== "number") {
    return res
      .status(400)
      .json({ message: "adjustment must be a number (positive or negative)" });
  }
  if (!["product", "factoryProduct"].includes(type)) {
    return res
      .status(400)
      .json({ message: "type must be 'product' or 'factoryProduct'" });
  }

  console.log("[DEBUG ADJUST RECEIVED]", {
    itemId,
    adjustment,
    type,
    body: req.body,
  });

  try {
    let Model;
    if (type === "factoryProduct") {
      Model = require("../models/FactoryProduct");
    } else {
      Model = require("../models/Product");
    }

    const item = await Model.findById(itemId);
    if (!item) {
      return res
        .status(404)
        .json({
          message: `${type === "factoryProduct" ? "Factory product" : "Product"} not found`,
        });
    }

    // Update fakeSold (never go below 0)
    item.fakeSold = Math.max(0, (item.fakeSold || 0) + adjustment);
    await item.save();

    // Invalidate cache (adjust keys if needed for factory)
    console.log(`Invalidating cache for ${type} ${itemId}`);
    await redis.del(CACHE_KEY); // normal products cache
    await redis.del("new_arrivals_*");
    // Optional: add factory-specific cache invalidation if you have one
    // await redis.del("factory_products_*");

    // Get real sold for response
    const realSold = await getRealSold(item._id, type); // you'll need to update getRealSold too (below)

    res.json({
      message: "Fake sold count updated successfully",
      itemId: item._id,
      type,
      fakeSold: item.fakeSold,
      realSold,
      displayedSold: item.fakeSold + realSold,
    });
  } catch (error) {
    logger.error({
      message: "Failed to adjust fake sold",
      error: error.message,
      itemId,
      type,
      adjustment,
      stack: error.stack,
    });
    res.status(500).json({ message: "Failed to update fake sold" });
  }
};

// ADMIN: Adjust fake sold count (super-admin only)
// const adjustFakeSold = async (req, res) => {
//   if (req.user.role !== "super-admin") {
//     return res.status(403).json({ message: "Forbidden: Super admin only" });
//   }

//   const { productId } = req.params;
//   const { adjustment } = req.body;

//   // Validation
//   if (!productId) {
//     return res.status(400).json({ message: "productId is required in URL params" });
//   }
//   if (typeof adjustment !== "number") {
//     return res.status(400).json({ message: "adjustment must be a number (positive or negative)" });
//   }

//   try {
//     const product = await Product.findById(productId);
//     if (!product) {
//       return res.status(404).json({ message: "Product not found" });
//     }

//     // Update fakeSold (never go below 0)
//     product.fakeSold = Math.max(0, (product.fakeSold || 0) + adjustment);
//     await product.save();

//    // In adjustFakeSold
//     console.log(`Invalidating cache for product ${productId}`);
//     await redis.del(CACHE_KEY);
//     await redis.del("new_arrivals_*");
//     console.log(`Cache invalidated. New fakeSold: ${product.fakeSold}`);

//     // Get real sold for response
//     const realSold = await getRealSold(product._id);

//     res.json({
//       message: "Fake sold count updated successfully",
//       productId: product._id,
//       fakeSold: product.fakeSold,
//       realSold,
//       displayedSold: product.fakeSold + realSold
//     });
//   } catch (error) {
//     logger.error({
//       message: "Failed to adjust fake sold",
//       error: error.message,
//       productId,
//       adjustment,
//       stack: error.stack
//     });
//     res.status(500).json({ message: "Failed to update fake sold" });
//   }
// };

// TRUST CARD ENDPOINT
const getStoreTrustStats = async (req, res) => {
  const { id } = req.params;

  try {
    const store = await Store.findById(id);
    if (!store) return res.status(404).json({ message: "Store not found" });

    // 1. Total Orders (completed/delivered)
    const totalOrders = await Order.countDocuments({
      storeId: store._id,
      status: { $in: ["delivered", "completed"] },
    });

    // 2. Disputes
    const disputeOrders = await Order.find({
      storeId: store._id,
      dispute: { $exists: true },
    }).select("disputeStatus");

    const totalDisputes = disputeOrders.length;
    const settledDisputes = disputeOrders.filter(
      (o) => o.disputeStatus === "resolved" || o.disputeStatus === "settled",
    ).length;

    // 3. Buyer Rating (aggregate from products)
    const products = await Product.find({ store: store._id }).select(
      "avgRating reviewCount",
    );

    let totalRatingSum = 0;
    let totalReviewCount = 0;
    products.forEach((p) => {
      if (p.avgRating) totalRatingSum += p.avgRating * (p.reviewCount || 0);
      totalReviewCount += p.reviewCount || 0;
    });
    const avgRating =
      totalReviewCount > 0
        ? (totalRatingSum / totalReviewCount).toFixed(1)
        : "0.0";
    const ratingCount = totalReviewCount;

    // 4. Trust Score (example formula - customize as needed)
    const unsettled = totalDisputes - settledDisputes;
    let trustScore =
      (parseFloat(avgRating) || 5) + totalOrders / 100 - unsettled * 2;
    trustScore = Math.min(10, Math.max(0, trustScore)).toFixed(1);

    res.json({
      totalOrders,
      disputes: { total: totalDisputes, settled: settledDisputes },
      buyerRating: { avg: parseFloat(avgRating), count: ratingCount },
      trustScore: parseFloat(trustScore),
      joinDate: store.createdAt,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error computing trust stats" });
  }
};

module.exports = {
  createStore,
  getStore,
  getStoreBySubdomain,
  getMyStore,
  getAllStores,
  getVendorStores,
  toggleStoreStatus,
  createProduct,
  toggleProductStatus,
  deleteProduct,
  updateStore,
  deleteStore,
  getProduct,
  getProductBySlug,
  getAllProducts,
  getNewArrivals,
  updateProduct,
  adjustFakeSold,
  getStoreTrustStats,
  getVendorAllStores,
  getVendorAllProducts,
};
