const express = require('express');
const router = express.Router();
const factoryController = require('../../controllers/factoryController');
const { verifyToken } = require('../../middlewares/authMiddleware');
const upload = require('../../middlewares/multer');


// Public
router.get('/', factoryController.getAllFactories);
router.get('/latest', factoryController.getLatestFactoryProducts);

// Protected
router.get('/my-factories', verifyToken, factoryController.getMyFactories);
router.get('/products/all', factoryController.getAllFactoryProducts);

// Factory Products
router.post('/products', verifyToken, upload, factoryController.createFactoryProduct);
router.put('/products/:id', verifyToken, upload, factoryController.updateFactoryProduct);
router.delete('/products/:id', verifyToken, factoryController.deleteFactoryProduct);
router.delete('/products/:id/media', verifyToken, factoryController.deleteFactoryProductMedia);

// Factory Store
router.post('/', verifyToken, upload, factoryController.createFactoryStore);
router.put('/:slug', verifyToken, upload, factoryController.updateFactoryStore);
router.delete('/:slug', verifyToken, factoryController.deleteFactoryStore);

// 🔥 ALWAYS LAST
router.get('/product/:id', factoryController.getFactoryProduct);
router.get('/:slug', factoryController.getFactoryBySlug);

// ── Public ────────────────────────────────────────────────
// router.get('/', factoryController.getAllFactories);
// router.get('/latest', factoryController.getLatestFactoryProducts);

// // Protected – fixed paths first
// router.get('/my-factories', verifyToken, factoryController.getMyFactories);
// router.get('/products/all', factoryController.getAllFactoryProducts);

// // Now the dynamic ones (they must come after all literal paths)
// router.get('/:slug', factoryController.getFactoryBySlug);
// router.get('/product/:id', factoryController.getFactoryProduct);

// // Factory Store – more specific first
// router.post('/', verifyToken, upload, factoryController.createFactoryStore);
// router.put('/:slug', verifyToken, upload, factoryController.updateFactoryStore);
// router.delete('/:slug', verifyToken, factoryController.deleteFactoryStore);

// // Factory Products
// router.post('/products', verifyToken, upload, factoryController.createFactoryProduct);
// router.put('/products/:id', verifyToken, upload, factoryController.updateFactoryProduct);
// router.delete('/products/:id', verifyToken, factoryController.deleteFactoryProduct);

// router.delete('/products/:id/media', verifyToken, upload, factoryController.deleteFactoryProductMedia);



module.exports = router;