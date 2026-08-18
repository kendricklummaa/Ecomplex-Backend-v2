const FraudRisk = require("../models/FraudRisk");
const logger = require("./logger"); // assuming you have this

const deviceFingerprintMiddleware = async (req, res, next) => {
  // Only run if user is authenticated
  if (!req.user?._id) return next();

  const fingerprint = req.headers["x-device-fingerprint"];
  const ip = req.clientIp;

  // If no fingerprint header (e.g., old client), skip silently
  if (!fingerprint) return next();

  try {
    let risk = await FraudRisk.findOne({ userId: req.user._id });
    if (!risk) {
      risk = new FraudRisk({ userId: req.user._id });
    }

    const ipChanged = risk.metadata.lastIp !== ip;
    const deviceChanged = risk.metadata.lastDevice !== fingerprint;

    // Only update counts if something actually changed
    if (ipChanged || deviceChanged) {
      if (ipChanged) {
        risk.metadata.ipCount = (risk.metadata.ipCount || 0) + 1;
        risk.metadata.lastIp = ip;
      }
      if (deviceChanged) {
        risk.metadata.deviceCount = (risk.metadata.deviceCount || 0) + 1;
        risk.metadata.lastDevice = fingerprint;
      }

      risk.updatedAt = new Date();

      // Raise risk if too many devices or IPs (fraud ring indicator)
      if (risk.metadata.deviceCount > 5 || risk.metadata.ipCount > 8) {
        if (!risk.flags.includes("shared_device")) {
          risk.flags.push("shared_device");
        }
        risk.riskScore = Math.max(risk.riskScore, 70);
      }

      await risk.save();
    }
  } catch (err) {
    logger.error("Device fingerprint tracking failed", {
      userId: req.user._id,
      error: err.message,
    });
    // Don't block request on error
  }

  next();
};

module.exports = deviceFingerprintMiddleware;