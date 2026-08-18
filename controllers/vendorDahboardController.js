const Store = require('../models/Store');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const Order = require('../models/Order');
const logger = require('../middlewares/logger');

const buildDateKey = (date) => date.toISOString().split('T')[0];

const getVendorDashboardStats = async (req, res) => {
  try {
    const vendorId = req.user._id;

    const vendor = await User.findById(vendorId).select('stores').lean();
    if (!vendor || !vendor.stores || vendor.stores.length === 0) {
      return res.json({
        stats: {
          totalEarnings: 0,
          availableBalance: 0,
          escrowBalance: 0,
          totalOrders: 0,
          pendingAction: 0,
          pendingVerification: 0,
          openDisputes: 0,
          completionRate: 0,
          activeStores: 0,
          totalStores: 0,
        },
        revenueTimeline: [],
        recentActivity: [],
      });
    }

    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 89);
    ninetyDaysAgo.setHours(0, 0, 0, 0);

    const [wallet, storeList, orderSummary, revenueAggregation, recentOrders] = await Promise.all([
      Wallet.findOne({ userId: vendorId }).select('balance payoutBalance escrowBalance transactions').lean(),
      Store.find({ vendorId }).select('name status').lean(),
      Order.aggregate([
        { $match: { storeId: { $in: vendor.stores } } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            pendingAction: {
              $sum: {
                $cond: [{ $in: ['$status', ['processing', 'shipped']] }, 1, 0],
              },
            },
            pendingVerification: {
              $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] },
            },
            openDisputes: {
              $sum: { $cond: [{ $eq: ['$disputeStatus', 'open'] }, 1, 0] },
            },
            completedOrders: {
              $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
            },
          },
        },
      ]),
      Wallet.aggregate([
        { $match: { userId: vendorId } },
        { $unwind: '$transactions' },
        {
          $match: {
            'transactions.type': 'completed',
            'transactions.createdAt': { $gte: ninetyDaysAgo },
          },
        },
        {
          $group: {
            _id: {
              year: { $year: '$transactions.createdAt' },
              month: { $month: '$transactions.createdAt' },
              day: { $dayOfMonth: '$transactions.createdAt' },
            },
            revenue: { $sum: '$transactions.amount' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
      ]),
      Order.find({ storeId: { $in: vendor.stores } })
        .sort({ createdAt: -1 })
        .limit(25)
        .select('orderId createdAt total')
        .lean(),
    ]);

    if (!wallet) {
      return res.status(404).json({ message: 'Wallet not found' });
    }

    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setUTCDate(yesterdayStart.getUTCDate() - 1);
    const tomorrowStart = new Date(todayStart);
    tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);

    const transactions = wallet.transactions || [];
    const completedTransactions = transactions.filter((transaction) => transaction.type === 'completed');
    const escrowTransactions = transactions.filter((transaction) => transaction.type === 'escrow');

    const timelineMap = revenueAggregation.reduce((acc, row) => {
      const date = new Date(row._id.year, row._id.month - 1, row._id.day);
      acc[buildDateKey(date)] = {
        revenue: row.revenue || 0,
        orders: row.orders || 0,
      };
      return acc;
    }, {});

    const revenueTimeline = [];
    for (let index = 0; index < 90; index += 1) {
      const current = new Date(todayStart);
      current.setDate(current.getDate() - 89 + index);
      const dateKey = buildDateKey(current);
      const dayData = timelineMap[dateKey] || { revenue: 0, orders: 0 };
      revenueTimeline.push({
        date: dateKey,
        revenue: dayData.revenue,
        orders: dayData.orders,
      });
    }

    const todayReleased = completedTransactions
      .filter((transaction) => {
        const date = new Date(transaction.createdAt);
        return date >= todayStart && date < tomorrowStart;
      })
      .reduce((sum, transaction) => sum + transaction.amount, 0);

    const yesterdayReleased = completedTransactions
      .filter((transaction) => {
        const date = new Date(transaction.createdAt);
        return date >= yesterdayStart && date < todayStart;
      })
      .reduce((sum, transaction) => sum + transaction.amount, 0);

    const todayEscrow = escrowTransactions
      .filter((transaction) => {
        const date = new Date(transaction.createdAt);
        if (!(date >= todayStart && date < tomorrowStart)) return false;
        return !completedTransactions.some(
          (completedTransaction) =>
            completedTransaction.orderId &&
            completedTransaction.orderId.toString() === transaction.orderId?.toString(),
        );
      })
      .reduce((sum, transaction) => sum + transaction.amount, 0);

    const yesterdayEscrow = escrowTransactions
      .filter((transaction) => {
        const date = new Date(transaction.createdAt);
        if (!(date >= yesterdayStart && date < todayStart)) return false;
        return !completedTransactions.some(
          (completedTransaction) =>
            completedTransaction.orderId &&
            completedTransaction.orderId.toString() === transaction.orderId?.toString(),
        );
      })
      .reduce((sum, transaction) => sum + transaction.amount, 0);

    const totalWithdrawn = transactions
      .filter((transaction) => transaction.type === 'withdrawal')
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount || 0), 0);

    const stats = {
      totalEarnings: (wallet.payoutBalance || 0) + totalWithdrawn,
      totalWithdrawn,
      availableBalance: wallet.payoutBalance || 0,
      escrowBalance: wallet.escrowBalance || 0,
      totalOrders: orderSummary[0]?.totalOrders || 0,
      pendingAction: orderSummary[0]?.pendingAction || 0,
      pendingVerification: orderSummary[0]?.pendingVerification || 0,
      openDisputes: orderSummary[0]?.openDisputes || 0,
      completionRate:
        (orderSummary[0]?.totalOrders || 0) > 0
          ? Math.round(((orderSummary[0]?.completedOrders || 0) / orderSummary[0].totalOrders) * 100)
          : 0,
      activeStores: storeList.filter((store) => store.status === 'active').length,
      totalStores: storeList.length,
      todayEarnings: todayReleased,
      todayEscrow,
      yesterdayEarnings: yesterdayReleased,
      yesterdayEscrow,
      revenue90d: completedTransactions.reduce((sum, transaction) => sum + transaction.amount, 0),
      orders90d: completedTransactions.length,
    };

    const recentOrdersById = new Map(recentOrders.map((order) => [order._id.toString(), order]));
    const recentActivity = transactions
      .slice()
      .sort((left, right) => new Date(right.createdAt || right.date) - new Date(left.createdAt || left.date))
      .slice(0, 10)
      .map((transaction) => ({
        ...transaction,
        _id: transaction._id || String(Math.random()),
        orderId: transaction.orderId
          ? recentOrdersById.get(transaction.orderId.toString())?.orderId || null
          : null,
      }));

    res.json({
      stats,
      revenueTimeline,
      recentActivity,
    });
  } catch (error) {
    logger.error('Dashboard stats error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

module.exports = { getVendorDashboardStats };
