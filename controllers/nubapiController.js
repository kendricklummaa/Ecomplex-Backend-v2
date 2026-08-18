const axios = require("axios");
const rateLimit = require("express-rate-limit");

// Rate limiter: max 5 requests per minute per IP
const verifyAccountLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 5,
  message: {
    message: "Too many requests, please try again later.",
  },
});

let cachedBanks = null;
let lastFetch = 0;

const normalizeBanksResponse = (payload) => {
  const source = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload)
      ? payload
      : payload && typeof payload === "object"
        ? Object.entries(payload).map(([code, value]) => {
            if (value && typeof value === "object") {
              return {
                code: String(
                  value.code ||
                    value.bank_code ||
                    value.bankCode ||
                    value.id ||
                    code,
                ),
                name:
                  value.name ||
                  value.bank_name ||
                  value.bankName ||
                  value.label ||
                  code,
              };
            }

            return {
              code: String(code),
              name: String(value),
            };
          })
        : [];

  return source
    .map((bank, index) => {
      const code = String(
        bank?.code ||
          bank?.bank_code ||
          bank?.bankCode ||
          bank?.value ||
          bank?.id ||
          "",
      ).trim();
      const name = String(
        bank?.name ||
          bank?.bank_name ||
          bank?.bankName ||
          bank?.label ||
          `Bank ${index + 1}`,
      ).trim();

      return { code, name };
    })
    .filter((bank) => bank.code && bank.name);
};

// Controller function
const verifyBankAccount = async (req, res) => {
  try {
    const { account_number, bank_code } = req.query;

    if (!account_number || !bank_code) {
      return res.status(400).json({ message: "Missing parameters" });
    }

    const response = await axios.get(
      `https://nubapi.com/api/verify?account_number=${account_number}&bank_code=${bank_code}`,
      {
        headers: {
          Authorization: `Bearer ${process.env.NUBAPI_TOKEN}`,
        },
      },
    );

    console.log("[nubapiController] verify response", {
      account_number,
      bank_code,
      status: response.status,
      data: response.data,
    });

    res.status(200).json(response.data);
  } catch (error) {
    console.error("[nubapiController] verify failed", {
      account_number: req.query.account_number,
      bank_code: req.query.bank_code,
      message: error.message,
      data: error.response?.data,
    });
    res.status(500).json({ message: "API call failed" });
  }
};

const getBanks = async (req, res) => {
  const now = Date.now();

  // cache for 24 hours
  if (cachedBanks && now - lastFetch < 24 * 60 * 60 * 1000) {
    return res.json(cachedBanks);
  }

  try {
    const response = await axios.get(
      "https://api.paystack.co/bank?country=nigeria",
      {
        headers: {
          Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
        },
      },
    );

    cachedBanks = normalizeBanksResponse(response.data).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    lastFetch = now;

    res.json(cachedBanks);
  } catch (error) {
    console.error(" failed to fetch banks", {
      message: error.message,
      data: error.response?.data,
    });
    res.status(500).json({
      message: "Failed to fetch banks",
    });
  }
};

module.exports = {
  verifyBankAccount,
  getBanks,
  verifyAccountLimiter,
};
