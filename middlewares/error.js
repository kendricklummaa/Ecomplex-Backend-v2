const logger = require("./logger");

const errorHandler = (err, req, res, next) => {
  const statusCode = res.statusCode === 200 ? 500 : res.statusCode;
  const message = err.message || 'Something went wrong';

  logger.error({
    message: 'Error occurred',
    error: message,
    stack: err.stack,
    ip: req.clientIp || req.socket.remoteAddress,
  });

  // Map Firebase errors to user-friendly messages
  const firebaseErrors = {
    'auth/invalid-credential': 'Invalid email or password',
    'auth/email-already-in-use': 'Email already registered',
    'auth/weak-password': 'Password must be at least 6 characters',
    'auth/invalid-id-token': 'Invalid Google token',
    'auth/user-not-found': 'User not found, please sign up',
  };

  res.status(statusCode).json({
    message:
      statusCode >= 500
        ? "Server error"
        : firebaseErrors[err.code] || message,
  });
};

module.exports = errorHandler;
