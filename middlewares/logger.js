const winston = require("winston");

const logger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.colorize({ all: true }), // 🎨 add colors
    winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      return `${timestamp} [${level}]: ${message}${
        Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : ""
      }`;
    })
  ),
  transports: [new winston.transports.Console()],
});

module.exports = logger;
