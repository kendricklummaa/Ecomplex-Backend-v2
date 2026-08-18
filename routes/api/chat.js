const express = require('express');
const router = express.Router();
const {
  sendMessage,
  getUserChats,
  getChatMessages,
  createOrGetChat,
  getOrCreateSupportChat,
  getOrCreateTradeChat
} = require('../../controllers/chatController');
const { verifyToken } = require('../../middlewares/authMiddleware');
const { uploadMediaChat } = require('../../config/awsChat');
const upload = require('../../middlewares/chatUpload.js');

router.post('/', verifyToken, createOrGetChat);
router.get('/', verifyToken, getUserChats);
router.post('/support', verifyToken, getOrCreateSupportChat);
router.post('/trade', verifyToken, getOrCreateTradeChat);
router.get('/:chatId', verifyToken, getChatMessages);
router.post('/:chatId/message', verifyToken, sendMessage);


// CHAT MEDIA UPLOAD ROUTE
router.post("/upload", verifyToken, upload, async (req, res) => {
  try {
    const results = await Promise.all(
      req.files.map(file =>
        uploadMediaChat(file.path, "chat/messages", file.mimetype)
      )
    );

    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: "Upload failed" });
  }
});


module.exports = router;
