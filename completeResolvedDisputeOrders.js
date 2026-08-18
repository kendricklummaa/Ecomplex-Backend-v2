// scripts/complete-resolved-dispute-orders.js
const mongoose = require('mongoose');
require('dotenv').config();

const Order = require('./models/Order'); // Adjust path
const Support = require('./models/Support');

async function completeResolvedDisputeOrders() {
  console.log('Starting migration: Auto-complete orders with resolved disputes...\n');

  try {
    await mongoose.connect(process.env.DB_URI);
    console.log('Connected to MongoDB\n');

    // 1. Find all resolved dispute tickets with orderId
    const resolvedDisputes = await Support.find({
      type: 'dispute',
      status: 'Resolved',
      orderId: { $exists: true, $ne: null }
    }).select('orderId');

    const orderIds = [...new Set(resolvedDisputes.map(d => d.orderId))];
    console.log(`Found ${orderIds.length} unique orders with resolved disputes\n`);

    let updatedCount = 0;

    for (const orderId of orderIds) {
      const order = await Order.findOne({ orderId });

      if (!order) {
        console.log(`Order not found: ${orderId}`);
        continue;
      }

      if (order.status === 'completed') {
        console.log(`Already completed: ${orderId}`);
        continue;
      }

      if (order.disputeStatus !== 'resolved') {
        order.disputeStatus = 'resolved';
      }

      order.status = 'completed';
      await order.save();

      updatedCount++;
      console.log(`COMPLETED: ${orderId} → status: completed`);
    }

    console.log('\nMigration Complete!');
    console.log(`Total orders updated: ${updatedCount}`);
  } catch (err) {
    console.error('Migration failed:', err.message);
  } finally {
    await mongoose.disconnect();
    process.exit();
  }
}

completeResolvedDisputeOrders();