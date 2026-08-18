// utils/deleteMedia.js
const { cloudinary } = require("../config/cloudinary");
const { S3Client, DeleteObjectCommand, DeleteObjectsCommand } = require("@aws-sdk/client-s3");
const logger = require("../middlewares/logger");

const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'eu-north-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

// Helper to extract Cloudinary public_id
function extractPublicId(url) {
  if (!url || typeof url !== 'string') return null;

  try {
    let path = url.replace(/^https?:\/\/[^/]+\/[^/]+\//, '');
    path = path.replace(/^(image|video|raw)\/upload\//, '');
    path = path.replace(/^v\d+\//, '');
    path = path.replace(/[^/]+,[^/]+\//g, '');
    path = path.replace(/\.[^/.]+$/, '');
    return path.replace(/^\/+|\/+$/g, '');
  } catch (e) {
    console.error("Failed to extract public_id from URL:", url, e);
    return null;
  }
}

// Hybrid Delete Function - Now properly handles video + thumbnail
const deleteCloudinaryMedia = async (mediaUrls = []) => {
  if (!mediaUrls?.length) return;

  try {
    const cloudinaryImageIds = [];
    const cloudinaryVideoIds = [];
    const awsKeys = [];

    mediaUrls.forEach(url => {
      if (!url) return;

      // ==================== CLOUDINARY ====================
      if (url.includes('cloudinary.com') || url.includes('res.cloudinary')) {
        const publicId = extractPublicId(url);
        if (!publicId) return;

        const lowerUrl = url.toLowerCase();
        if (lowerUrl.endsWith('.mp4') || lowerUrl.endsWith('.webm') || 
            lowerUrl.includes('/video/upload/')) {
          cloudinaryVideoIds.push(publicId);
        } else {
          cloudinaryImageIds.push(publicId);
        }
      } 
      // ==================== AWS S3 / CloudFront ====================
      else if (url.includes('amazonaws.com') || url.includes(process.env.CLOUDFRONT_URL || 'cloudfront')) {
        try {
          const urlObj = new URL(url);
          let key = urlObj.pathname.startsWith('/') ? urlObj.pathname.slice(1) : urlObj.pathname;
          
          awsKeys.push(key);

          // 🔥 AUTO DELETE THUMBNAIL IF THIS IS A VIDEO
          if (key.match(/\.(mp4|webm|mov|avi|mkv)$/i)) {
            const thumbnailKey = key.replace(/\.\w+$/i, '.jpg');
            awsKeys.push(thumbnailKey);
          }
        } catch (e) {
          console.error("Failed to parse AWS URL:", url);
        }
      }
    });

    // Delete from Cloudinary
    if (cloudinaryImageIds.length > 0) {
      await cloudinary.api.delete_resources(cloudinaryImageIds, {
        resource_type: 'image',
        invalidate: true,
      });
    }

    if (cloudinaryVideoIds.length > 0) {
      await cloudinary.api.delete_resources(cloudinaryVideoIds, {
        resource_type: 'video',
        invalidate: true,
      });
    }

    // Delete from AWS S3 (video + thumbnail together)
    if (awsKeys.length > 0) {
      // Remove duplicates just in case
      const uniqueKeys = [...new Set(awsKeys)];

      const deleteParams = {
        Bucket: process.env.AWS_BUCKET_NAME,
        Delete: {
          Objects: uniqueKeys.map(key => ({ Key: key })),
          Quiet: true
        }
      };

      await s3Client.send(new DeleteObjectsCommand(deleteParams));
    }

  } catch (err) {
     console.error("❌ [deleteCloudinaryMedia] ERROR occurred:", err);
    console.error("Error Name:", err.name);
    console.error("Error Message:", err.message);
    console.error("Error Stack:", err.stack);
    
    logger.error(`Failed to delete media: ${err.message || err}`);
    console.error(err);
  }
};

module.exports = { deleteCloudinaryMedia, extractPublicId };






// const { cloudinary } = require("../config/cloudinary");


// const logger = require("../middlewares/logger");

// // Helper to extract clean public_id from Cloudinary secure_url
// function extractPublicId(url) {
//   if (!url || typeof url !== 'string') return null;

//   try {
//     // Remove protocol, host, cloud_name
//     let path = url.replace(/^https?:\/\/[^/]+\/[^/]+\//, '');

//     // Remove resource_type/upload if present
//     path = path.replace(/^(image|video|raw)\/upload\//, '');

//     // Remove version folder (v123456...)
//     path = path.replace(/^v\d+\//, '');

//     // Remove any transformation params (w_800,c_fill/ etc.)
//     path = path.replace(/[^/]+,[^/]+\//g, '');

//     // Remove extension (.jpg, .png, .mp4, etc.)
//     path = path.replace(/\.[^/.]+$/, '');

//     // Clean leading/trailing slashes
//     return path.replace(/^\/+|\/+$/g, '');
//   } catch (e) {
//     console.error("Failed to extract public_id from URL:", url, e);
//     return null;
//   }
// }

// const deleteCloudinaryMedia = async (mediaUrls = []) => {
//   if (!mediaUrls.length) return;

//   // console.log("Media URLs to delete:", mediaUrls);

//   try {
//     const imagePublicIds = [];
//     const videoPublicIds = [];

//     mediaUrls.forEach(url => {
//       const publicId = extractPublicId(url);
//       if (!publicId) return;

//       const lowerUrl = url.toLowerCase();
//       if (
//         lowerUrl.endsWith('.mp4') ||
//         lowerUrl.endsWith('.webm') ||
//         lowerUrl.includes('/video/upload/')
//       ) {
//         videoPublicIds.push(publicId);
//       } else {
//         imagePublicIds.push(publicId);
//       }
//     });

//     // Delete images
//     if (imagePublicIds.length > 0) {
//       const imageResult = await cloudinary.api.delete_resources(imagePublicIds, {
//         resource_type: 'image',
//         invalidate: true,
//       });
//     }

//     // Delete videos
//     if (videoPublicIds.length > 0) {
//       const videoResult = await cloudinary.api.delete_resources(videoPublicIds, {
//         resource_type: 'video',
//         invalidate: true,
//       });
//     }

//   } catch (err) {
//     logger.error(`Failed to delete Cloudinary media: ${err.message || err}`);
//   }
// };

// module.exports = { deleteCloudinaryMedia, extractPublicId };