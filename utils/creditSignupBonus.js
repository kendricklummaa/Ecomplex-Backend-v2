const User = require("../models/User");
const Wallet = require("../models/Wallet");

const SIGNUP_BONUS = 3000;

const creditSignupBonus = async (userId) => {
  // Guard: only credit once
  const user = await User.findById(userId);
  if (!user || user.signupBonusCredited) return;

  await Wallet.findOneAndUpdate(
    { userId },
    {
      $inc: { bonusBalance: SIGNUP_BONUS },
      $push: {
        transactions: {
          type: "bonus",
          amount: SIGNUP_BONUS,
          status: "completed",
          description: "Welcome bonus — valid on orders ₦20,000 and above",
        },
      },
    }
  );

  await User.findByIdAndUpdate(userId, { signupBonusCredited: true });
};

module.exports = { creditSignupBonus };