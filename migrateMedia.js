require("dotenv").config();
const mongoose = require("mongoose");
const axios = require("axios");
const { uploadMedia } = require("./config/aws");


// =====================
// CONFIG
// =====================
const BATCH_SIZE = 20;

// connect DB
mongoose.connect(process.env.DB_URI);

// =====================
// MIGRATE SINGLE FILE
// =====================
const migrateUrl = async (url) => {
  if (!url || !url.includes("cloudinary")) return url;

  try {
    const res = await axios.get(url, {
      responseType: "arraybuffer",
    });

    const buffer = Buffer.from(res.data);

    const key = `migrated/${Date.now()}-${Math.random()
      .toString(36)
      .substring(7)}`;

    const newUrl = await uploadMediaFromBuffer(buffer, key);

    console.log("Migrated:", url);

    return newUrl;

  } catch (err) {
    console.error("FAILED:", url);
    return url; // fallback
  }
};

// =====================
// AWS UPLOAD (BUFFER VERSION)
// =====================
const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
const Product = require("./models/Product");
const Store = require("./models/Store");

const s3 = new S3Client({
  region: process.env.AWS_REGION || "eu-north-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const uploadMediaFromBuffer = async (buffer, key) => {
  await s3.send(
    new PutObjectCommand({
      Bucket: process.env.AWS_BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: "image/jpeg",
    })
  );

  return `${process.env.CLOUDFRONT_URL}/${key}`;
};

// =====================
// PROCESS PRODUCTS
// =====================
const processProducts = async () => {
  let skip = 0;

  while (true) {
    const products = await Product.find()
      .skip(skip)
      .limit(BATCH_SIZE);

    if (products.length === 0) break;

    for (const product of products) {
      try {
        // gallery images
        product.galleryImages = await Promise.all(
          (product.galleryImages || []).map(migrateUrl)
        );

        // variations
        product.variations = await Promise.all(
          (product.variations || []).map(async (v) => {
            if (!v.image) return v;

            return {
              ...v.toObject(),
              image: await migrateUrl(v.image),
            };
          })
        );

        await product.save();
        console.log("Updated product:", product._id);

      } catch (err) {
        console.error("Product failed:", product._id);
      }
    }

    skip += BATCH_SIZE;
    console.log(`Processed product batch: ${skip}`);
  }
};

// =====================
// PROCESS STORES
// =====================
const processStores = async () => {
  let skip = 0;

  while (true) {
    const stores = await Store.find()
      .skip(skip)
      .limit(BATCH_SIZE);

    if (stores.length === 0) break;

    for (const store of stores) {
      try {
        store.images = await Promise.all(
          (store.images || []).map(migrateUrl)
        );

        await store.save();
        console.log("Updated store:", store._id);

      } catch (err) {
        console.error("Store failed:", store._id);
      }
    }

    skip += BATCH_SIZE;
    console.log(`Processed store batch: ${skip}`);
  }
};

// =====================
// RUN EVERYTHING
// =====================
const run = async () => {
  console.log("🚀 Migration started...");

  await processProducts();
  await processStores();

  console.log("✅ ALL DONE");
  process.exit();
};

run();