// // routes/api/vendor/invoice.js
// const express = require("express");
// const { verifyToken } = require("../../../middlewares/authMiddleware");
// const {
//   createInvoice,
//   getCreatedInvoices,
//   getReceivedInvoices,
//   verifyInvoice,
// } = require("../../../controllers/invoiceController");

// const router = express.Router();
// router.post('/invoices', verifyToken, createInvoice);
// router.get('/invoices/created', verifyToken, getCreatedInvoices);
// router.get('/invoices/received', verifyToken, getReceivedInvoices);
// router.post('/invoices/:id/verify', verifyToken, verifyInvoice);

// module.exports = router;