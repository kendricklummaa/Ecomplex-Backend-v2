require("dotenv").config();

const { server } = require("./app");
const connectDB = require("./config/database");
const { initTelegramBot } = require("./utils/telegram");

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    // Initialize Telegram bot polling
    initTelegramBot();

    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Failed to connect to database:", error);
    process.exit(1);
  });
