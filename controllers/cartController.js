// controllers/cartController.js
const logger = require('../middlewares/logger');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const Store = require('../models/Store');
const User = require('../models/User');


// const addToCart = async (req, res) => {
//   try {
//     const { productId, variationId, quantity, price, storeId, deliveryMethod, pickupState, addOnsData } = req.body;
//     const userId = req.user._id;

//     // Validate product
//     if (!deliveryMethod || !['standard', 'waybill', 'pickup'].includes(deliveryMethod)) {
//       return res.status(400).json({ message: 'please select a delivery method' });
//     }
//      if (deliveryMethod === 'pickup' && !pickupState) {
//       return res.status(400).json({ message: 'Pickup state is required for pickup delivery' });
//     }

//     const product = await Product.findById(productId);
//     if (!product || product.status !== 'active') {
//       return res.status(404).json({ message: 'Product not found' });
//     }

//     // Validate store
//     const store = await Store.findById(storeId);
//     if (!store || store.status !== 'active') {
//       return res.status(404).json({ message: 'Store not found' });
//     }

//     // Validate variation
//     let finalPrice = price;
//     let finalVariationId = variationId;
//     // if (variationId && product.variations.length > 0) {
//     //   const variation = product.variations.find(v => v.id === variationId);
//     //   if (!variation) return res.status(400).json({ message: 'Invalid variation' });
//     //   finalPrice = variation.price;
//     //   finalVariationId = variation.id;

//     //   if (variation.stock < quantity) {
//     //     return res.status(400).json({ message: `Only ${variation.stock} in stock` });
//     //   }
//     // } else if (product.stock < quantity) {
//     //   return res.status(400).json({ message: `Only ${product.stock} in stock` });
//     // }

//     // Find or create cart
//     if (variationId && product.variations.length > 0) {
//   const variation = product.variations.find(v => v.id === variationId);
//   if (!variation) return res.status(400).json({ message: 'Invalid variation' });
//   finalPrice = variation.price;
//   finalVariationId = variation.id;

//   // If variation stock is null or undefined → assume unlimited (common for food menu items)
//   if (variation.stock !== null && variation.stock !== undefined && variation.stock < quantity) {
//     return res.status(400).json({ message: `Only ${variation.stock} in stock for this variation` });
//   }
// } else {
//   // Base product stock check
//   if (product.stock < quantity) {
//     return res.status(400).json({ message: `Only ${product.stock} in stock` });
//   }
// }
//     let cart = await Cart.findOne({ userId });
//     if (!cart) {
//       cart = new Cart({ userId, items: [] });
//     }

//     // Check if item exists
//     const existingItemIndex = cart.items.findIndex(item => 
//       item.productId.toString() === productId && 
//       item.variationId === finalVariationId
//     );

//     if (existingItemIndex > -1) {
//       cart.items[existingItemIndex].quantity += quantity;
//       cart.items[existingItemIndex].deliveryMethod = deliveryMethod;
//       cart.items[existingItemIndex].pickupState = deliveryMethod === 'pickup' ? pickupState : null;
//       if (addOnsData?.length > 0) {
//     cart.items[existingItemIndex].addOns = addOnsData;
//   }
//     } else {
//       cart.items.push({
//         productId,
//         variationId: finalVariationId,
//         storeId,
//         quantity,
//         price: finalPrice,
//         deliveryMethod,
//         pickupState: deliveryMethod === 'pickup' ? pickupState : null,
//         addOns: addOnsData || []
//       });
//     }

//     // // Recalculate total
//     // cart.total = cart.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
//     // Recalculate total INCLUDING add-ons
//   cart.total = cart.items.reduce((sum, item) => {
//   const base = item.price * item.quantity;
//   const addOnsTotal = (item.addOns || []).reduce((aSum, addon) => 
//     aSum + (addon.price * addon.quantity * item.quantity), 0
//   );
//   return sum + base + addOnsTotal;
// }, 0);
//     cart.updatedAt = new Date();

//     await cart.save();
    
//     // ✅ PERFECT: SINGLE POPULATE WITH VARIATION IMAGES!
//     await Cart.populate(cart, [
//       { 
//         path: 'items.productId', 
//         select: 'name shortDescription galleryImages variations deliveryDetails deliveryTypes pickupDetails status foodSettings category minimumBuy',
//         populate: {
//           path: 'variations.image', 
//           select: 'url secure_url'
//         }
//       },
//       { path: 'items.storeId', select: 'name' }
//     ]);
    
//     res.json({ items: cart.items, total: cart.total });
//   } catch (error) {
//     logger.error({ message: 'Add to cart failed', error: error.message });
//     res.status(500).json({ message: 'Failed to add to cart' });
//   }
// };


const addToCart = async (req, res) => {
  try {
     console.log("addToCart called with body:", req.body);  // ← ADD THIS

    const { 
      productId, 
      variationId, 
      quantity, 
      price, 
      storeId, 
      deliveryMethod, 
      pickupState, 
      addOnsData,
      note,  
    } = req.body;

    const userId = req.user._id;

    // Required validation
    if (!deliveryMethod || !['standard', 'waybill', 'pickup'].includes(deliveryMethod)) {
      return res.status(400).json({ message: 'Please select a delivery method' });
    }
    if (deliveryMethod === 'pickup' && !pickupState) {
      return res.status(400).json({ message: 'Pickup state is required for pickup delivery' });
    }

    const product = await Product.findById(productId);
    if (!product || product.status !== 'active') {
      return res.status(404).json({ message: 'Product not found or inactive' });
    }

    const store = await Store.findById(storeId);
    if (!store || store.status !== 'active') {
      return res.status(404).json({ message: 'Store not found or inactive' });
    }

    // Stock check
    let finalPrice = price;
    let finalVariationId = variationId;
    let availableStock = product.stock;

    if (variationId && product.variations?.length) {
      const variation = product.variations.find(v => v.id === variationId);
      if (!variation) return res.status(400).json({ message: 'Invalid variation' });
      finalPrice = variation.price || price;
      finalVariationId = variation.id;
      availableStock = variation.stock ?? Infinity; // null/undefined = unlimited
    }

    if (quantity > availableStock) {
      return res.status(400).json({ 
        message: `Only ${availableStock === Infinity ? 'unlimited' : availableStock} in stock` 
      });
    }

    let cart = await Cart.findOne({ userId });
    if (!cart) cart = new Cart({ userId, items: [] });

    // Check for existing item (same product + variation)
    const existingIndex = cart.items.findIndex(item => 
      item.productId.toString() === productId && 
      item.variationId === finalVariationId
    );

    if (existingIndex > -1) {
      cart.items[existingIndex].quantity += quantity;
      cart.items[existingIndex].deliveryMethod = deliveryMethod;
      cart.items[existingIndex].pickupState = deliveryMethod === 'pickup' ? pickupState : null;
      if (addOnsData?.length) cart.items[existingIndex].addOns = addOnsData;
    } else {
      cart.items.push({
        productId,
        variationId: finalVariationId,
        storeId,
        quantity,
        price: finalPrice,
        deliveryMethod,
        pickupState: deliveryMethod === 'pickup' ? pickupState : null,
        addOns: addOnsData || [],
        note: note || "",  
      });
    }

    // Recalculate total (items + add-ons only)
    cart.total = cart.items.reduce((sum, item) => {
      const base = item.price * item.quantity;
      const addOnsTotal = (item.addOns || []).reduce(
        (a, addon) => a + addon.price * addon.quantity * item.quantity, 0
      );
      return sum + base + addOnsTotal;
    }, 0);

    cart.updatedAt = new Date();
    await cart.save();

    // Populate response – NO deliveryDetails anymore
    await Cart.populate(cart, [
      { 
        path: 'items.productId', 
        select: 'name shortDescription galleryImages variations deliveryTypes pickupDetails status foodSettings category minimumBuy note',
        populate: { path: 'variations.image', select: 'url secure_url' }
      },
      { path: 'items.storeId', select: 'name' }
    ]);

    res.json({ items: cart.items, total: cart.total });
  } catch (error) {
    console.error("addToCart error:", error);  // ← better logging
    logger.error({ message: 'Add to cart failed', error: error.message });
    res.status(500).json({ message: 'Failed to add to cart' });
  }
};


const getCart = async (req, res) => {
  try {
    const userId = req.user._id;
    
    // PERFECT: SINGLE POPULATE WITH VARIATION IMAGES!
    const cart = await Cart.findOne({ userId })
      .populate([
        { 
          path: 'items.productId', 
          select: 'name shortDescription galleryImages variations deliveryTypes pickupDetails status category foodSettings category minimumBuy note',
          populate: {
            path: 'variations.image', 
            select: 'url secure_url'
          }
        },
        { path: 'items.storeId', select: 'name' }
      ])
      .lean();

    if (!cart) {
      return res.json({ items: [], total: 0 });
    }

    res.json({ items: cart.items, total: cart.total });
  } catch (error) {
    logger.error({ message: 'Get cart failed', error: error.message });
    res.status(500).json({ message: 'Failed to fetch cart' });
  }
};

const updateCart = async (req, res) => {
  try {
    const { itemId, quantity, deliveryMethod, pickupState } = req.body;
    const userId = req.user._id;

    const cart = await Cart.findOne({ userId });
    if (!cart) return res.status(404).json({ message: 'Cart not found' });

    const itemIndex = cart.items.findIndex(item => 
      item._id.toString() === itemId
    );

    if (itemIndex === -1) {
      return res.status(404).json({ message: 'Item not found' });
    }

    const cartItem = cart.items[itemIndex];
    const product = await Product.findById(cartItem.productId);

    if (!product || product.status !== 'active') {
      return res.status(404).json({ message: 'Product no longer available' });
    }

    // === NEW: VALIDATE MINIMUM BUY ===
    const minBuy = product.minimumBuy || 1;

    if (quantity < minBuy) {
      return res.status(400).json({
        message: `Minimum purchase is ${minBuy} item${minBuy > 1 ? 's' : ''}`
      });
    }

    // === VALIDATE STOCK (for variation or base product) ===
    // let availableStock = product.stock;

    // if (cartItem.variationId) {
    //   const variation = product.variations.find(v => v.id === cartItem.variationId);
    //   if (!variation) {
    //     return res.status(400).json({ message: 'Variation no longer exists' });
    //   }
    //   availableStock = variation.stock;
    // }

    // if (quantity > availableStock) {
    //   return res.status(400).json({
    //     message: `Only ${availableStock} in stock`
    //   });
    // }

    // === VALIDATE STOCK (for variation or base product) ===
let availableStock = product.stock;

if (cartItem.variationId) {
  const variation = product.variations.find(v => v.id === cartItem.variationId);
  if (!variation) {
    return res.status(400).json({ message: 'Variation no longer exists' });
  }

  availableStock = variation.stock !== null && variation.stock !== undefined 
    ? variation.stock 
    : Infinity; // or a very large number like 999999
}

if (quantity > availableStock) {
  return res.status(400).json({
    message: `Only ${availableStock} in stock${cartItem.variationId ? ' for this variation' : ''}`
  });
}

    // === ALL GOOD — UPDATE QUANTITY ===
    if (quantity < 1) {
      cart.items.splice(itemIndex, 1);
    } else {
      cart.items[itemIndex].quantity = quantity;


      // Optional: update delivery method
      if (deliveryMethod) {
        if (!['standard', 'waybill', 'pickup'].includes(deliveryMethod)) {
          return res.status(400).json({ message: 'Invalid delivery method' });
        }
        cart.items[itemIndex].deliveryMethod = deliveryMethod;
        cart.items[itemIndex].pickupState = deliveryMethod === 'pickup' ? pickupState : null;
      }
    }
    

    // // Recalculate total
    // cart.total = cart.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    // Recalculate total INCLUDING add-ons
  cart.total = cart.items.reduce((sum, item) => {
  const base = item.price * item.quantity;
  const addOnsTotal = (item.addOns || []).reduce((aSum, addon) => 
    aSum + (addon.price * addon.quantity * item.quantity), 0
  );
  return sum + base + addOnsTotal;
}, 0);
    cart.updatedAt = new Date();

    await cart.save();

    // Populate response
    await Cart.populate(cart, [
      { 
        path: 'items.productId', 
        select: 'name shortDescription galleryImages variations deliveryDetails deliveryTypes pickupDetails  status foodSettings category minimumBuy stock selectedLga note',
        populate: { path: 'variations.image', select: 'url secure_url' }
      },
      { path: 'items.storeId', select: 'name' }
    ]);

    res.json({ items: cart.items, total: cart.total });
  } catch (error) {
    logger.error({ message: 'Update cart failed', error: error.message });
    res.status(500).json({ message: 'Failed to update cart' });
  }
};

const removeFromCart = async (req, res) => {
  try {
    const { itemId } = req.params;
    const userId = req.user._id;

    const cart = await Cart.findOne({ userId });
    if (!cart) return res.status(404).json({ message: 'Cart not found' });

    cart.items = cart.items.filter(item => item._id.toString() !== itemId);
    // cart.total = cart.items.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    // Recalculate total INCLUDING add-ons
  cart.total = cart.items.reduce((sum, item) => {
  const base = item.price * item.quantity;
  const addOnsTotal = (item.addOns || []).reduce((aSum, addon) => 
    aSum + (addon.price * addon.quantity * item.quantity), 0
  );
  return sum + base + addOnsTotal;
}, 0);
    cart.updatedAt = new Date();

    await cart.save();
    
    // ✅ PERFECT: SINGLE POPULATE WITH VARIATION IMAGES!
    await Cart.populate(cart, [
      { 
        path: 'items.productId', 
        select: 'name shortDescription galleryImages variations deliveryDetails deliveryTypes pickupDetails status foodSettings category minimumBuy note selectedLga',
        populate: {
          path: 'variations.image', 
          select: 'url secure_url'
        }
      },
      { path: 'items.storeId', select: 'name' }
    ]);

    res.json({ items: cart.items, total: cart.total });
  } catch (error) {
    logger.error({ message: 'Remove from cart failed', error: error.message });
    res.status(500).json({ message: 'Failed to remove item' });
  }
};

const clearCart = async (req, res) => {
  try {
    const userId = req.user._id;
    await Cart.findOneAndDelete({ userId });
    res.json({ items: [], total: 0 });
  } catch (error) {
    logger.error({ message: 'Clear cart failed', error: error.message });
    res.status(500).json({ message: 'Failed to clear cart' });
  }
};

module.exports = { addToCart, getCart, updateCart, removeFromCart, clearCart };

