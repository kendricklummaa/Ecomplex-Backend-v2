//  routes/api/vendor/stores
const express = require("express");
const router = express.Router();
const {
  createStore,
  getStore,
  getAllStores,
  toggleStoreStatus,
  createProduct,
  toggleProductStatus,
  deleteProduct,
  getVendorStores,
  updateStore,
  deleteStore,
  getProduct,
  updateProduct,
  getMyStore,
  getAllProducts,
  adjustFakeSold,
  getStoreTrustStats,
  getVendorAllStores,
  getVendorAllProducts,
} = require("../../../controllers/vendorController");
const { verifyToken } = require("../../../middlewares/authMiddleware");
const upload = require("../../../middlewares/multer");
const {
  getDeliveryProfiles,
  getDeliveryProfileById,
  createDeliveryProfile,
  updateDeliveryProfile,
  deleteDeliveryProfile,
} = require("../../../controllers/delivery");
const {
  createInvoice,
  getCreatedInvoices,
  getReceivedInvoices,
  getInvoiceById,
  markInvoiceAsSeen,
} = require("../../../controllers/invoiceController");

router.post("/stores", verifyToken, upload, createStore);
router.get("/stores/:id", getStore);
router.get("/my-stores/:id", verifyToken, getMyStore);
router.get("/stores", getAllStores);
router.get("/all/products", getAllProducts);
router.patch("/fake-sold/:itemId", verifyToken, adjustFakeSold);
router.get("/vendor-stores", verifyToken, getVendorStores);
router.get("/vendor/all-stores", verifyToken, getVendorAllStores);
router.get("/vendor/all-products", verifyToken, getVendorAllProducts);
router.patch("/stores/:id/toggle", verifyToken, toggleStoreStatus);
router.post("/stores/:storeId/products", verifyToken, upload, createProduct);
router.patch("/products/:id/toggle", verifyToken, toggleProductStatus);
router.delete("/products/:id", verifyToken, deleteProduct);
router.put("/stores/:id", verifyToken, upload, updateStore);
router.delete("/stores/:id", verifyToken, deleteStore);
router.get("/products/:id", getProduct);
router.put("/products/:id", verifyToken, upload, updateProduct);

// delivery vendor profile
router.get("/delivery-profiles", verifyToken, getDeliveryProfiles);
router.get("/delivery-profiles/:id", verifyToken, getDeliveryProfileById);
router.post("/delivery-profiles", verifyToken, createDeliveryProfile);
router.put("/delivery-profiles/:id", verifyToken, updateDeliveryProfile);
router.delete("/delivery-profiles/:id", verifyToken, deleteDeliveryProfile);

// invoice
router.post("/invoices", verifyToken, createInvoice);
router.get("/invoices/created", verifyToken, getCreatedInvoices);
router.get("/invoices/received", verifyToken, getReceivedInvoices);
router.get("/invoices/:id", verifyToken, getInvoiceById);
router.patch("/:id/seen", verifyToken, markInvoiceAsSeen);
router.patch("/invoices/:id/seen", verifyToken, markInvoiceAsSeen);

// TRUST CARD
router.get("/:id/trust-stats", verifyToken, getStoreTrustStats);

module.exports = router;
