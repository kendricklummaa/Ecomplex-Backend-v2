
require('dotenv').config();

const mongoose = require('mongoose');
const EmailTemplate = require('./models/EmailTemplate');


const templates = [
  {
    type: 'orderReceived',
    subject: 'New Order Received! #{{orderId}}',
    html: `
      <div style="background-color: #f9f9f9; padding: 30px; border: 1px solid #e0e0e0; border-radius: 12px; font-family: 'Helvetica Neue', Arial, sans-serif; text-align: center; max-width: 600px; margin: 0 auto;">
        <h1 style="color: #008080; font-size: 28px; margin-bottom: 10px;">New Order at {{storeName}}!</h1>
        <p style="color: #333; font-size: 16px; line-height: 1.6; margin-bottom: 20px;">
          You have a new order #{{orderId}} from {{buyerName}} for ₦{{total}}. Please process it promptly.
        </p>
        <a href="https://khalifacomplex.com/vendor/orders/{{orderId}}" 
          style="display: inline-block; padding: 14px 28px; background-color: #008080; color: #fff; font-size: 16px; font-weight: bold; text-decoration: none; border-radius: 6px; margin: 20px 0;">
          View Order
        </a>
        <p style="color: #333; font-size: 14px;">
          Best regards, <br/>
          <strong>The Khalifa Complex Team</strong>
        </p>
      </div>
    `,
  },
  {
    type: 'shipped',
    subject: 'Your Order #{{orderId}} Has Shipped!',
    html: `
      <div style="background-color: #f9f9f9; padding: 30px; border: 1px solid #e0e0e0; border-radius: 12px; font-family: 'Helvetica Neue', Arial, sans-serif; text-align: center; max-width: 600px; margin: 0 auto;">
        <h1 style="color: #008080; font-size: 28px; margin-bottom: 10px;">Order Shipped!</h1>
        <p style="color: #333; font-size: 16px; line-height: 1.6; margin-bottom: 20px;">
          Your order #{{orderId}} from {{storeName}} has shipped! Estimated delivery: {{estDelivery}}.
        </p>
        <a href="https://khalifacomplex.com/orders/{{orderId}}" 
          style="display: inline-block; padding: 14px 28px; background-color: #008080; color: #fff; font-size: 16px; font-weight: bold; text-decoration: none; border-radius: 6px; margin: 20px 0;">
          Track Order
        </a>
        <p style="color: #333; font-size: 14px;">
          Best regards, <br/>
          <strong>The Khalifa Complex Team</strong>
        </p>
      </div>
    `,
  },
  {
    type: 'delivered',
    subject: 'Your Order #{{orderId}} Has Been Delivered!',
    html: `
      <div style="background-color: #f9f9f9; padding: 30px; border: 1px solid #e0e0e0; border-radius: 12px; font-family: 'Helvetica Neue', Arial, sans-serif; text-align: center; max-width: 600px; margin: 0 auto;">
        <h1 style="color: #008080; font-size: 28px; margin-bottom: 10px;">Order Delivered!</h1>
        <p style="color: #333; font-size: 16px; line-height: 1.6; margin-bottom: 20px;">
          Your order #{{orderId}} from {{storeName}} has been delivered. Please verify delivery with this code: <strong>{{verificationCode}}</strong>.
        </p>
        <a href="https://khalifacomplex.com/orders/{{orderId}}" 
          style="display: inline-block; padding: 14px 28px; background-color: #008080; color: #fff; font-size: 16px; font-weight: bold; text-decoration: none; border-radius: 6px; margin: 20px 0;">
          Verify Delivery
        </a>
        <p style="color: #333; font-size: 14px;">
          Best regards, <br/>
          <strong>The Khalifa Complex Team</strong>
        </p>
      </div>
    `,
  },
  {
    type: 'completed',
    subject: 'Order #{{orderId}} Completed!',
    html: `
      <div style="background-color: #f9f9f9; padding: 30px; border: 1px solid #e0e0e0; border-radius: 12px; font-family: 'Helvetica Neue', Arial, sans-serif; text-align: center; max-width: 600px; margin: 0 auto;">
        <h1 style="color: #008080; font-size: 28px; margin-bottom: 10px;">Order Completed!</h1>
        <p style="color: #333; font-size: 16px; line-height: 1.6; margin-bottom: 20px;">
          Order #{{orderId}} at {{storeName}} for ₦{{total}} has been verified and completed. Funds are now in your withdrawable balance.
        </p>
        <a href="https://khalifacomplex.com/vendor/wallet" 
          style="display: inline-block; padding: 14px 28px; background-color: #008080; color: #fff; font-size: 16px; font-weight: bold; text-decoration: none; border-radius: 6px; margin: 20px 0;">
          View Wallet
        </a>
        <p style="color: #333; font-size: 14px;">
          Best regards, <br/>
          <strong>The Khalifa Complex Team</strong>
        </p>
      </div>
    `,
  },
];

const seedEmailTemplates = async () => {
  try {
    await mongoose.connect(process.env.DB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });

    await EmailTemplate.deleteMany({});
    await EmailTemplate.insertMany(templates);
    console.log('Email templates seeded!');
    process.exit(0);
  } catch (error) {
    console.error('Seeding failed:', error);
    process.exit(1);
  }
};

seedEmailTemplates();