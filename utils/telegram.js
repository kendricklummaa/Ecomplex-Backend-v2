// utils/telegramBot.js
const axios = require("axios");

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const MINI_APP_URL = process.env.TELEGRAM_MINI_APP_URL; // e.g., https://t.me/GuuzellEscrowBot/guuzell

if (!BOT_TOKEN) {
  console.warn("⚠️ TELEGRAM_BOT_TOKEN not set — bot commands will not work");
}

/**
 * Send a message to a user via the bot
 */
async function sendTelegramMessage(telegramId, message, options = {}) {
  if (!BOT_TOKEN || !telegramId) {
    console.warn("Telegram notification skipped: missing token or ID");
    return;
  }

  try {
    await axios.post(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      chat_id: telegramId,
      text: message,
      parse_mode: "HTML",
      ...options,
    });
  } catch (error) {
    console.error("Failed to send Telegram message:", error.message);
  }
}

/**
 * Send an invoice notification with a deep link
 */
async function notifyInvoiceCreated(
  telegramId,
  invoiceId,
  senderName,
  itemName,
  total,
) {
  const deepLink = `${MINI_APP_URL}?startapp=inv_${invoiceId}`;

  const formattedTotal = Number(total ?? 0).toLocaleString();

  await sendTelegramMessage(
    telegramId,
    `📄 <b>New invoice from ${senderName}</b>\n\n` +
      `Item: ${itemName}\n` +
      `Amount: ₦${formattedTotal}\n\n` +
      `Tap below to review and pay securely.`,
    {
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "📄 Review & Pay",
              url: deepLink,
            },
          ],
        ],
      },
    },
  );
}

/**
 * Set up webhook or polling for bot commands
 * Call this once when your server starts
 */
async function initTelegramBot() {
  if (!BOT_TOKEN) return;

  try {
    // Get bot info to verify token works
    const { data } = await axios.get(
      `https://api.telegram.org/bot${BOT_TOKEN}/getMe`,
    );
    console.log(`✅ Telegram bot connected: @${data.result.username}`);

    // Set up long polling to listen for commands
    pollForUpdates();
  } catch (error) {
    console.error("❌ Failed to initialize Telegram bot:", error.message);
  }
}

/**
 * Long polling — listens for /start and other commands
 */
let offset = 0;
async function pollForUpdates() {
  while (true) {
    try {
      const { data } = await axios.get(
        `https://api.telegram.org/bot${BOT_TOKEN}/getUpdates`,
        {
          params: { offset, timeout: 30 },
        },
      );

      for (const update of data.result) {
        offset = update.update_id + 1;
        await handleUpdate(update);
      }
    } catch (error) {
      console.error("Telegram polling error:", error.message);
      await new Promise((resolve) => setTimeout(resolve, 5000)); // retry after 5s
    }
  }
}

/**
 * Handle incoming bot messages
 */
async function handleUpdate(update) {
  const message = update.message;
  if (!message?.text) return;

  const chatId = message.chat.id;
  const text = message.text.trim();

  // /start command
  if (text === "/start" || text.startsWith("/start ")) {
    await sendTelegramMessage(
      chatId,
      `👋 <b>Welcome to Guuzell Escrow!</b>\n\n` +
        `Secure transactions made simple. Buy and sell with confidence using our escrow platform.\n\n` +
        `Tap the button below to open the app:`,
      {
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "🚀 Open Guuzell App",
                url: MINI_APP_URL,
              },
            ],
          ],
        },
      },
    );
  }

  // /help command
  else if (text === "/help") {
    await sendTelegramMessage(
      chatId,
      `<b>How Guuzell Works:</b>\n\n` +
        `1️⃣ Seller creates an invoice\n` +
        `2️⃣ Buyer receives notification here\n` +
        `3️⃣ Buyer pays — funds held in escrow\n` +
        `4️⃣ Buyer releases funds when satisfied\n\n` +
        `Need assistance? Contact support@guuzell.com`,
    );
  }
}

module.exports = {
  sendTelegramMessage,
  notifyInvoiceCreated,
  initTelegramBot,
};
