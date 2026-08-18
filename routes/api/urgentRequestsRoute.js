// routes/api/urgentRequestsRoute.js
const express = require('express');
const router = express.Router();
const upload = require('../../middlewares/multer');
const { verifyToken } = require('../../middlewares/authMiddleware');
const {
  getAll,
  getAllAdmin,
  create,
  approve,
  reject,
  updateStatus,
  update,
  remove,
  like,
  toggleAutoApprove,
  getMyRequests,
  updateMyRequest,
  deleteMyRequest,
} = require('../../controllers/urgentRequestsController');

// ── Public ────────────────────────────────────────────────────────
router.get('/', getAll);
router.post('/:id/like', like);

// ── Any logged-in user ────────────────────────────────────────────
// Users can submit posts; they go pending unless auto-approve is on
router.post('/', verifyToken, upload, create);

// ── Super admin only ──────────────────────────────────────────────
router.get('/admin/all', verifyToken, getAllAdmin);
router.get('/my',  verifyToken, getMyRequests);
router.post('/:id/approve', verifyToken, approve);
router.post('/:id/reject', verifyToken, reject);
router.patch('/:id/status', verifyToken, updateStatus);
router.patch('/:id', verifyToken, upload, update);
router.put('/my/:id', verifyToken, upload, updateMyRequest);
router.delete('/:id', verifyToken, remove);
router.delete('/my/:id', verifyToken, deleteMyRequest);
router.post('/settings/toggle-auto-approve', verifyToken, toggleAutoApprove);



module.exports = router;

// Register in app.js:
// const urgentRequestsRouter = require('./routes/api/urgentRequestsRoute');
// app.use('/api/urgent-requests', urgentRequestsRouter);




// // routes/urgentRequests.js
// const express = require('express');
// const router = express.Router();
// const multer = require('multer');
// const upload = require('../../middlewares/multer');
// const {
 
//   create,
//   updateStatus,
//    update, 
//   remove,
//   like,
//   getAll,
// } = require('../../controllers/urgentRequestsController');
// const { verifyToken } = require('../../middlewares/authMiddleware');

// // Public
// router.get('/', getAll);
// router.post('/:id/like', like);

// // Super admin 
// router.post('/', verifyToken, upload, create);
// router.patch('/:id/status', verifyToken, updateStatus);
// router.patch('/:id', verifyToken, upload, update);
// router.delete('/:id', verifyToken, remove);

// module.exports = router;

// // ── Register in your main server/app.js ──────────────────────────
// // const urgentRequestsRouter = require('./routes/urgentRequests');
// // app.use('/api/urgent-requests', urgentRequestsRouter);