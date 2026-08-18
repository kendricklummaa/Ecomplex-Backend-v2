const BankAccount = require("../models/BankAccount");

// GET: Fetch all saved bank accounts for authenticated user
exports.getSavedBankAccounts = async (req, res) => {
  try {
    const accounts = await BankAccount.find({ user: req.user._id })
      .select("bankName bankCode accountNumber accountName isDefault")
      .sort({ isDefault: -1, createdAt: -1 });

    res.status(200).json(accounts);
  } catch (error) {
    console.error("Get saved accounts error:", error);
    res.status(500).json({ message: "Failed to fetch saved accounts" });
  }
};

// POST: Save new bank account (after successful name verification)
exports.saveBankAccount = async (req, res) => {
  const { bankName, bankCode, accountNumber, accountName, setAsDefault } =
    req.body;

  if (!bankName || !bankCode || !accountNumber || !accountName) {
    return res.status(400).json({ message: "All fields are required" });
  }

  try {
    // Check if account already exists for user
    const existing = await BankAccount.findOne({
      user: req.user._id,
      accountNumber,
      bankCode,
    });

    if (existing) {
      return res.status(400).json({ message: "This account is already saved" });
    }

    const newAccount = new BankAccount({
      user: req.user._id,
      bankName,
      bankCode,
      accountNumber,
      accountName,
      isDefault: setAsDefault || false,
    });

    if (setAsDefault) {
      await BankAccount.updateMany(
        { user: req.user._id },
        { isDefault: false }
      );
    }

    await newAccount.save();

    res.status(201).json({
      message: "Bank account saved successfully",
      account: newAccount,
    });
  } catch (error) {
    console.error("Save bank account error:", error);
    res.status(500).json({ message: "Failed to save bank account" });
  }
};

// PATCH: Set default bank account
exports.setDefaultBankAccount = async (req, res) => {
  const { accountId } = req.params;

  try {
    // Clear current default
    await BankAccount.updateMany({ user: req.user._id }, { isDefault: false });

    // Set new default
    const account = await BankAccount.findOneAndUpdate(
      { _id: accountId, user: req.user._id },
      { isDefault: true },
      { new: true }
    );

    if (!account) {
      return res.status(404).json({ message: "Account not found" });
    }

    res.status(200).json({ message: "Default account updated", account });
  } catch (error) {
    console.error("Set default error:", error);
    res.status(500).json({ message: "Failed to update default account" });
  }
};

// DELETE: Remove saved bank account
exports.deleteBankAccount = async (req, res) => {
  const { accountId } = req.params;

  try {
    const account = await BankAccount.findOneAndDelete({
      _id: accountId,
      user: req.user._id,
    });

    if (!account) {
      return res.status(404).json({ message: "Account not found" });
    }

    res.status(200).json({ message: "Bank account removed" });
  } catch (error) {
    console.error("Delete account error:", error);
    res.status(500).json({ message: "Failed to delete account" });
  }
};
