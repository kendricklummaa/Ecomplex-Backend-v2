
// backend/routes/api/support.js
const express = require('express');
const router = express.Router();
const { verifyToken } = require('../../middlewares/authMiddleware');
const rateLimit = require('express-rate-limit');
const {
  createTicket,
  getMyTickets,
  getTicketById,
  sendMessage,
  resolveDispute,
  updateSupportTicketStatus
} = require('../../controllers/supportController');
const upload = require('../../middlewares/multerSupport');

const supportCreateRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: { message: "Too many support tickets, please try again later" },
});

const supportMessageRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { message: "Too many support messages, please slow down" },
});

router.post('/', supportCreateRateLimit, verifyToken, createTicket);
router.get('/my', verifyToken, getMyTickets);
router.get('/:ticketId', verifyToken, getTicketById);
router.post('/:ticketId/message', supportMessageRateLimit, verifyToken, upload.array('files', 5), sendMessage);
router.post('/:ticketId/resolve', verifyToken, resolveDispute);
router.post('/:ticketId/status', verifyToken, updateSupportTicketStatus);

module.exports = router;

