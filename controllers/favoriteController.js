// controllers/favoriteController.js
const FactoryStore = require('../models/FactoryStore');
const Product = require('../models/Product');
const Store = require('../models/Store');
const User = require('../models/User');

const toggleFavoriteProduct = async (req, res) => {
  try {
    const { productId } = req.params;
    const user = await User.findOne({ uid: req.user.uid });

    if (!user) return res.status(404).json({ message: 'User not found' });

    const productExists = user.favorites.products.includes(productId);
    
    if (productExists) {
      user.favorites.products.pull(productId);
    } else {
      user.favorites.products.push(productId);
    }

    await user.save();

    res.json({
      success: true,
      isLiked: !productExists,
      count: user.favorites.products.length
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

const toggleFavoriteStore = async (req, res) => {
  try {
    const { storeId } = req.params;
    const user = await User.findOne({ uid: req.user.uid });

    if (!user) return res.status(404).json({ message: 'User not found' });

    const storeExists = user.favorites.stores.includes(storeId);

    if (storeExists) {
      user.favorites.stores.pull(storeId);
    } else {
      user.favorites.stores.push(storeId);
    }

    await user.save();

    // Support BOTH Store and FactoryStore
    let store = await Store.findById(storeId);
    let isFactory = false;

    if (!store) {
      store = await FactoryStore.findById(storeId);
      isFactory = true;
    }

    if (store) {
      store.favoritesCount = storeExists 
        ? Math.max(0, store.favoritesCount - 1) 
        : store.favoritesCount + 1;
      await store.save();
    }

    console.log("Returning favoritesCount:", store?.favoritesCount);

    res.json({
      success: true,
      isLiked: !storeExists,
      favoritesCount: store ? store.favoritesCount : 0
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

const getFavorites = async (req, res) => {
  try {
    const user = await User.findOne({ uid: req.user.uid })
      .select('favorites');

    if (!user) return res.status(404).json({ message: 'User not found' });

    // POPULATE PRODUCTS WITH STORE INFO
    const populatedProducts = await Product.find({ 
      _id: { $in: user.favorites.products } 
    })
    .populate('store', 'name _id images') 
    .lean();

    // Get normal stores
const normalStores = await Store.find({
  _id: { $in: user.favorites.stores }
})
.select('name description images address socialLinks views favoritesCount')
.lean();

// Get factory stores
const factoryStores = await FactoryStore.find({
  _id: { $in: user.favorites.stores }
})
.select('name description images address socialLinks views favoritesCount slug')
.lean();

// Merge both
const populatedStores = [...normalStores, ...factoryStores];

    // // POPULATE STORES FULLY
    // const populatedStores = await Store.find({ 
    //   _id: { $in: user.favorites.stores } 
    // })
    // .select('name description images address socialLinks views favoritesCount')
    // .lean();

    res.json({
      products: populatedProducts,
      stores: populatedStores
    });
  } catch (err) {
    console.error('getFavorites error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/admin/
const addFakeLikesToStore = async (req, res) => {
  try {
    const { storeId } = req.params;
    const { adjustment } = req.body; // e.g. 500 or 1000

    if (!Number.isInteger(adjustment) || adjustment < 0) {
      return res.status(400).json({ message: "Adjustment must be a non-negative integer" });
    }

    let store = await Store.findById(storeId);
    let modelType = "Store";

    if (!store) {
      store = await FactoryStore.findById(storeId);
      modelType = "FactoryStore";
    }

    if (!store) {
      return res.status(404).json({ message: "Store/Factory not found" });
    }

    // Add fake likes to existing count
    store.favoritesCount = (store.favoritesCount || 0) + adjustment;
    await store.save();

    res.json({
      success: true,
      storeId: store._id,
      model: modelType,
      newFavoritesCount: store.favoritesCount,
      addedFakeLikes: adjustment,
      message: `Added ${adjustment} fake likes. New total: ${store.favoritesCount}`
    });
  } catch (err) {
    console.error("addFakeLikes error:", err);
    res.status(500).json({ message: "Server error" });
  }
};



module.exports = { toggleFavoriteProduct, toggleFavoriteStore, getFavorites, addFakeLikesToStore };


