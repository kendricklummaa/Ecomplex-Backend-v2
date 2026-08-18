// config/cloudinary.js
const { uploadMedia } = require('./aws');
const cloudinary = require('cloudinary').v2;

const uploadImage = (filePath, folder = 'ecom/products', mimetype = '') => {
  return uploadMedia(filePath, folder, mimetype);
};



cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});


module.exports = { uploadImage, cloudinary };









// // config/cloudinary.js
// require('dotenv').config();
// const cloudinary = require('cloudinary').v2;

// cloudinary.config({
//   cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
//   api_key: process.env.CLOUDINARY_API_KEY,
//   api_secret: process.env.CLOUDINARY_API_SECRET,
// });

// const uploadImage = (filePath, folder = 'ecom/products', mimetype = '') => {
//   return new Promise((resolve, reject) => {
//     if (!filePath || typeof filePath !== 'string') {
//       return reject(new Error('Invalid file path'));
//     }

//     // Determine resource type
//     let resourceType = 'auto'; // Cloudinary detect (safest)
//     if (mimetype.startsWith('video/')) {
//       resourceType = 'video';
//     } else if (mimetype.startsWith('image/')) {
//       resourceType = 'image';
//     }

//     cloudinary.uploader.upload(
//       filePath,
//       {
//         folder,
//         resource_type: resourceType,          // ← Critical fix
//         // Optional: for videos, add these if needed
//         ...(resourceType === 'video' && {
//           eager: [{ width: 800, crop: 'scale' }], // optional preview
//           eager_async: true,
//         }),
//       },
//       (error, result) => {
//         if (error) {
//           console.error('Cloudinary upload error:', error);
//           reject(error);
//         } else {
//           resolve(result.secure_url);
//         }
//       }
//     );
//   });
// };

// module.exports = { cloudinary, uploadImage };


// config/cloudinary.js  ← We keep this filename for minimal disruption
