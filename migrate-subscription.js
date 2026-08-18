// scripts/migrate-subscription.js
const mongoose = require('mongoose');
const User = require('./models/User');
require('dotenv').config();

const migrateUsers = async () => {
  try {
    await mongoose.connect(process.env.DB_URI);
    console.log('Connected to MongoDB');

    const result = await User.updateMany(
      { subscriptionPlan: { $exists: false } },
      { 
        $set: { 
          subscriptionPlan: 'bronze',
          subscriptionExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) // 1 year default
        } 
      }
    );

    console.log(`Migration completed! Updated ${result.modifiedCount} users.`);
  } catch (err) {
    console.error('Migration failed:', err);
  } finally {
    mongoose.disconnect();
  }
};

migrateUsers();