// backend/middlewares/roleMiddleware.js
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const  logger  = require('./logger');

const restrictToRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      logger.warn({
        message: 'Unauthorized role access',
        role: req.user?.role,
        requiredRoles: roles,
        ip: req.clientIp,
      });
      return res.status(403).json({ message: 'Access denied' });
    }
    next();
  };
};

const restrictToAdmin = (req, res, next) => {
  if (!req.user || !(req.user.isAdmin || req.user.role === "super-admin")) {
    logger.warn({
      message: 'Unauthorized admin access',
      isAdmin: req.user?.isAdmin,
      ip: req.clientIp,
    });
    return res.status(403).json({ message: 'Access denied' });
  }
  next();
};

module.exports = { restrictToRole, restrictToAdmin };
