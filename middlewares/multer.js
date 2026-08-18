const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Ensure Uploads directory exists
const uploadDir = path.join(__dirname, '../../Uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
});

const upload = multer({
  storage,
  limits: {
    fileSize: 15 * 1024 * 1024,
    files: 25,
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype === 'video/mp4' || file.mimetype === 'video/webm') {
      cb(null, true);
    } else {
      cb(new Error('Only images and MP4/WebM videos are allowed'), false);
    }
  },
});

module.exports = upload.fields([
  { name: 'galleryImages', maxCount: 6 }, // Max 5 gallery images (4 images + 1 video)
  { name: 'variationImages', maxCount: 20 },
   { name: 'images', maxCount: 3 },
   { name: 'media', maxCount: 6 },
]);
