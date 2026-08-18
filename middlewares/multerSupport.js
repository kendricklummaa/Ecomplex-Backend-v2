// middlewares/multerSupport.js
const multer = require('multer');

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowed = ['image/', 'video/mp4', 'video/webm'];
    const isValid = allowed.some(t => file.mimetype.startsWith(t)) || allowed.includes(file.mimetype);
    cb(null, isValid);
  },
});

module.exports = upload; 