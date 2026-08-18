// config/aws.js
require('dotenv').config();
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
const ffprobePath = require('@ffprobe-installer/ffprobe').path;

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'eu-north-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

// Helper: Upload file to S3 + return CloudFront URL
const uploadToS3 = async (filePath, key, contentType) => {
  const fileContent = await fs.promises.readFile(filePath);

  const command = new PutObjectCommand({
    Bucket: process.env.AWS_BUCKET_NAME,
    Key: key,
    Body: fileContent,
    ContentType: contentType,
    CacheControl: 'max-age=31536000', // 1 year cache
  });

  await s3Client.send(command);
  return `${process.env.CLOUDFRONT_URL}/${key}`;
};

// Helper: Generate Thumbnail
const generateVideoThumbnail = (videoPath, outputPath) => {
  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .outputOptions([
        '-ss 00:00:01',   // Take frame at 1 second
        '-vframes 1',
        '-q:v 2',         // High quality
      ])
      .output(outputPath)
      .on('end', () => resolve())
      .on('error', (err) => reject(err))
      .run();
  });
};

// Main Upload Function
const uploadMedia = async (filePath, folder = 'ecom/products', mimetype = '') => {
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('Invalid file path');
  }

  const ext = path.extname(filePath).toLowerCase();
  const isVideo = mimetype.startsWith('video/') || ['.mp4', '.webm', '.mov'].includes(ext);

  let thumbnailPath = null;
  
  try {
    const uniqueId = uuidv4();
    const timestamp = Date.now();
    const baseName = `${folder}/${uniqueId}-${timestamp}`;

    let uploadedUrl;

    if (isVideo) {
      // 1. Upload Video
      const videoKey = `${baseName}${ext}`;
      uploadedUrl = await uploadToS3(filePath, videoKey, mimetype || 'video/mp4');

      // 2. Generate Thumbnail
      thumbnailPath = `${filePath}.thumb.jpg`;
      await generateVideoThumbnail(filePath, thumbnailPath);

      // 3. Upload Thumbnail with same base name but .jpg
      const thumbnailKey = `${baseName}.jpg`;
      await uploadToS3(thumbnailPath, thumbnailKey, 'image/jpeg');

      // Cleanup thumbnail temp file
    } else {
      // Image upload
      const imageKey = `${baseName}${ext}`;
      uploadedUrl = await uploadToS3(filePath, imageKey, mimetype || 'image/jpeg');
    }

    return uploadedUrl;

  } catch (error) {
    console.error('AWS S3 Upload Error:', error);
    throw error;
  } finally {
    await fs.promises.unlink(filePath).catch(() => {});
    if (thumbnailPath) {
      await fs.promises.unlink(thumbnailPath).catch(() => {});
    }
  }
};

module.exports = { uploadMedia };







// // config/aws.js
// require('dotenv').config();
// const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
// const path = require('path');
// const { v4: uuidv4 } = require('uuid');
// const fs = require('fs');
// const ffmpeg = require('fluent-ffmpeg');
// const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
// const ffprobePath = require('@ffprobe-installer/ffprobe').path;

// ffmpeg.setFfmpegPath(ffmpegPath);
// ffmpeg.setFfprobePath(ffprobePath);

// const s3Client = new S3Client({
//   region: process.env.AWS_REGION || 'eu-north-1',   
//   credentials: {
//     accessKeyId: process.env.AWS_ACCESS_KEY_ID,
//     secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
//   },
// });

// const uploadMedia = (filePath, folder = 'ecom/products', mimetype = '') => {
//   return new Promise(async (resolve, reject) => {
//     if (!filePath || typeof filePath !== 'string') {
//       return reject(new Error('Invalid file path'));
//     }

//     const fileName = `${folder}/${uuidv4()}-${Date.now()}${path.extname(filePath)}`;

//     try {
//       const fileContent = fs.readFileSync(filePath);

//       const command = new PutObjectCommand({
//         Bucket: process.env.AWS_BUCKET_NAME,
//         Key: fileName,
//         Body: fileContent,
//         ContentType: mimetype || 'application/octet-stream',
//       });

//       await s3Client.send(command);

//       // Return full CloudFront URL
//       const cloudfrontUrl = `${process.env.CLOUDFRONT_URL}/${fileName}`;
//       resolve(cloudfrontUrl);

//     } catch (error) {
//       console.error('AWS S3 Upload Error:', error);
//       reject(error);
//     }
//   });
// };

// module.exports = { uploadMedia };
