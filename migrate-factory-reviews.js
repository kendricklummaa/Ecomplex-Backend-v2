// migrate-factory-reviews.js
const mongoose = require('mongoose');
const FactoryStore = require('./models/FactoryStore'); // adjust path

require('dotenv').config(); // if needed for DB connection

mongoose.connect(process.env.DB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
}).then(async () => {
  console.log('Connected to DB');

  const factories = await FactoryStore.find({});

  for (const factory of factories) {
    let needsUpdate = false;

    if (factory.reviewCount === undefined || factory.reviewCount === null) {
      factory.reviewCount = factory.reviews?.length || 0;
      needsUpdate = true;
    }

    if (factory.avgRating === undefined || factory.avgRating === null) {
      if (factory.reviews?.length > 0) {
        const total = factory.reviews.reduce((sum, r) => sum + r.rating, 0);
        factory.avgRating = Number((total / factory.reviews.length).toFixed(1));
      } else {
        factory.avgRating = 0;
      }
      needsUpdate = true;
    }

    // If reviews array is missing but we have count > 0 (rare corruption)
    if (!factory.reviews && factory.reviewCount > 0) {
      factory.reviews = [];
      factory.reviewCount = 0;
      factory.avgRating = 0;
      needsUpdate = true;
    }

    if (needsUpdate) {
      await factory.save();
      console.log(`Updated factory ${factory.name} (${factory._id}): reviews=${factory.reviews?.length || 0}, count=${factory.reviewCount}, avg=${factory.avgRating}`);
    }
  }

  console.log('Migration complete.');
  mongoose.disconnect();
}).catch(err => {
  console.error('Migration failed:', err);
  mongoose.disconnect();
});