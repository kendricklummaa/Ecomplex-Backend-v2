// utils/subscriptionPlans.js
const subscriptionPlans = {
  bronze: {
    name: "Bronze",
    price: 2500,
    storesAllowed: 1,
    maxProducts: 30,
    priority: 1,
    features: [
      "1 Store",
      "Up to 20 Products",
      "Basic Analytics",
      "Good Store Listing Priority",
    ],
  },
  gold: {
    name: "Gold",
    price: 5000,
    storesAllowed: 2,
    maxProducts: 80,
    priority: 2,
    recommended: true,
    features: [
      "2 Stores",
      "Up to 80 Products Total",
      "Advanced Analytics",
      "Better Store Listing Priority",
    ],
  },
  diamond: {
    name: "Diamond",
    price: 10000,
    storesAllowed: 3,
    maxProducts: 200,
    priority: 3,
    features: [
      "3 Stores",
      "Up to 200 Products Total",
      "Advanced Analytics + Reports",
      "Top Level Store Listing Priority",
    ],
  },
  elite: {
    name: "Elite",
    price: 25000,
    storesAllowed: 5,
    maxProducts: Infinity,
    priority: 4,
    features: [
      "5 Stores",
      "Unlimited Products",
      "Premium Analytics & Insights",
      "Highest Listing Priority",
      "Dedicated Support",
    ],
  },
};

const getUserPlan = (user) => {
  return subscriptionPlans[user?.subscriptionPlan] || subscriptionPlans.bronze;
};

module.exports = {
  subscriptionPlans,
  getUserPlan,
};