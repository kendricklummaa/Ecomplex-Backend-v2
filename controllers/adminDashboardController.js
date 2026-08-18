const Order = require('../models/Order');
const Wallet = require('../models/Wallet');
const User = require('../models/User');
const Withdrawal = require('../models/Withdrawal');
const Store = require('../models/Store');
const FactoryStore = require('../models/FactoryStore');

const buildDateKey = (date) => date.toISOString().split('T')[0];

const getAdminDashboard = async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setUTCDate(yesterdayStart.getUTCDate() - 1);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const ninetyDaysAgo = new Date(todayStart);
    ninetyDaysAgo.setUTCDate(ninetyDaysAgo.getUTCDate() - 89);

    const [
      totalOrdersCount,
      totalGMVResult,
      adminUser,
      vendorCount,
      buyerCount,
      pendingWithdrawalsCount,
      todayOrdersResult,
      recentOrders,
      vendorWalletTotals,
      monthlyOrdersGrouped,
      yesterdayOrdersResult,
      pendingWithdrawalResult,
    ] = await Promise.all([
      Order.countDocuments(),
      Order.aggregate([{ $group: { _id: null, total: { $sum: '$total' } } }]),
      User.findOne({ role: 'super-admin' }).select('_id').lean(),
      User.countDocuments({ role: 'vendor' }),
      User.countDocuments({ role: 'buyer' }),
      Withdrawal.countDocuments({ status: 'pending' }),
      Order.aggregate([
        { $match: { createdAt: { $gte: todayStart } } },
        { $group: { _id: null, gmvToday: { $sum: '$total' }, ordersToday: { $sum: 1 } } },
      ]),
      Order.find().sort({ createdAt: -1 }).limit(50).select('orderId total createdAt').lean(),
      Wallet.aggregate([
        {
          $lookup: {
            from: 'users',
            localField: 'userId',
            foreignField: '_id',
            as: 'user',
          },
        },
        { $unwind: '$user' },
        { $match: { 'user.role': 'vendor' } },
        {
          $group: {
            _id: null,
            vendorEarnings: { $sum: '$payoutBalance' },
            escrowTotal: { $sum: '$escrowBalance' },
          },
        },
      ]),
      Order.aggregate([
        { $match: { createdAt: { $gte: monthStart } } },
        {
          $group: {
            _id: {
              storeId: '$storeId',
              buyerId: '$buyerId',
            },
            gmv: { $sum: '$total' },
            orders: { $sum: 1 },
            revenue: { $sum: '$adminFee' },
          },
        },
      ]),
      adminUser
        ? Wallet.findOne({ userId: adminUser._id }).select('payoutBalance').lean()
        : null,
      adminUser
        ? Wallet.aggregate([
            { $match: { userId: adminUser._id } },
            { $unwind: '$transactions' },
            {
              $match: {
                'transactions.type': 'platform_fee',
                'transactions.status': 'completed',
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
              },
            },
            { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
          ])
        : [],
      Order.aggregate([
        { $match: { createdAt: { $gte: yesterdayStart, $lt: todayStart } } },
        {
          $group: {
            _id: null,
            gmvYesterday: { $sum: '$total' },
            ordersYesterday: { $sum: 1 },
            revenueYesterdayFromOrders: { $sum: '$adminFee' },
          },
        },
      ]),
      Withdrawal.aggregate([
        { $match: { status: 'pending' } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
    ]);

    if (!adminUser) {
      return res.status(404).json({ message: 'Admin user not found' });
    }

    const [adminWallet, revenueAggregation] = await Promise.all([
      Wallet.findOne({ userId: adminUser._id }).select('payoutBalance').lean(),
      Wallet.aggregate([
        { $match: { userId: adminUser._id } },
        { $unwind: '$transactions' },
        {
          $match: {
            'transactions.type': 'platform_fee',
            'transactions.status': 'completed',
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
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
      ]),
    ]);

    if (!adminWallet) {
      return res.status(404).json({ message: 'Admin wallet not found' });
    }

    const gmvToday = todayOrdersResult[0]?.gmvToday || 0;
    const ordersToday = todayOrdersResult[0]?.ordersToday || 0;
    const gmvYesterday = yesterdayOrdersResult[0]?.gmvYesterday || 0;
    const ordersYesterday = yesterdayOrdersResult[0]?.ordersYesterday || 0;
    const todayRevenueKey = buildDateKey(todayStart);
    const yesterdayRevenueKey = buildDateKey(yesterdayStart);

    const revenueByDate = revenueAggregation.reduce((acc, row) => {
      const date = new Date(row._id.year, row._id.month - 1, row._id.day);
      acc[buildDateKey(date)] = row.revenue || 0;
      return acc;
    }, {});

    const revenueTimeline = [];
    for (let i = 0; i < 90; i++) {
      const current = new Date(todayStart);
      current.setDate(current.getDate() - 89 + i);
      const dateKey = buildDateKey(current);
      revenueTimeline.push({
        date: dateKey,
        gmv: 0,
        platformRevenue: revenueByDate[dateKey] || 0,
        orders: 0,
      });
    }

    const orderAggByDate = {};
    const orderTimelineAggregation = await Order.aggregate([
      { $match: { createdAt: { $gte: ninetyDaysAgo } } },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
            day: { $dayOfMonth: '$createdAt' },
          },
          gmv: { $sum: '$total' },
          orders: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
    ]);

    orderTimelineAggregation.forEach((day) => {
      const date = new Date(day._id.year, day._id.month - 1, day._id.day);
      orderAggByDate[buildDateKey(date)] = {
        gmv: day.gmv || 0,
        orders: day.orders || 0,
      };
    });

    for (const entry of revenueTimeline) {
      const orderData = orderAggByDate[entry.date] || { gmv: 0, orders: 0 };
      entry.gmv = orderData.gmv;
      entry.orders = orderData.orders;
    }

    const pendingWithdrawalsAmount = pendingWithdrawalResult[0]?.total || 0;

    const platformRevenueAllTime = adminWallet.payoutBalance || 0;
    const todayRevenue = revenueByDate[todayRevenueKey] || 0;
    const yesterdayRevenue = revenueByDate[yesterdayRevenueKey] || 0;

    const vendorEarnings = vendorWalletTotals[0]?.vendorEarnings || 0;
    const escrowTotal = vendorWalletTotals[0]?.escrowTotal || 0;

    const storeIds = new Set();
    const buyerIds = new Set();
    monthlyOrdersGrouped.forEach((row) => {
      const storeId = row._id.storeId?.toString();
      const buyerId = row._id.buyerId?.toString();
      if (storeId) storeIds.add(storeId);
      if (buyerId) buyerIds.add(buyerId);
    });

    const [normalStores, factoryStores, buyers] = await Promise.all([
      storeIds.size
        ? Store.find({ _id: { $in: [...storeIds] } }).select('_id name').lean()
        : [],
      storeIds.size
        ? FactoryStore.find({ _id: { $in: [...storeIds] } }).select('_id name').lean()
        : [],
      buyerIds.size
        ? User.find({ _id: { $in: [...buyerIds] } }).select('_id firstName lastName').lean()
        : [],
    ]);

    const storeLookup = new Map();
    [...normalStores, ...factoryStores].forEach((store) => {
      storeLookup.set(store._id.toString(), store);
    });

    const buyerLookup = new Map();
    buyers.forEach((buyer) => {
      buyerLookup.set(buyer._id.toString(), buyer);
    });

    const vendorMap = {};
    const buyerMap = {};

    monthlyOrdersGrouped.forEach((row) => {
      const storeKey = row._id.storeId?.toString();
      const buyerKey = row._id.buyerId?.toString();

      if (storeKey) {
        if (!vendorMap[storeKey]) {
          const storeDoc = storeLookup.get(storeKey);
          vendorMap[storeKey] = {
            name: storeDoc?.name || 'Unknown Store',
            gmv: 0,
            orders: 0,
            revenue: 0,
          };
        }
        vendorMap[storeKey].gmv += row.gmv || 0;
        vendorMap[storeKey].orders += row.orders || 0;
        vendorMap[storeKey].revenue += row.revenue || 0;
      }

      if (buyerKey) {
        if (!buyerMap[buyerKey]) {
          const buyerDoc = buyerLookup.get(buyerKey);
          const buyerName = buyerDoc
            ? `${buyerDoc.firstName || ''} ${buyerDoc.lastName || ''}`.trim() || 'Deleted User'
            : 'Deleted User';
          buyerMap[buyerKey] = {
            name: buyerName,
            spent: 0,
            orders: 0,
          };
        }
        buyerMap[buyerKey].spent += row.gmv || 0;
        buyerMap[buyerKey].orders += row.orders || 0;
      }
    });

    const topVendors = Object.values(vendorMap)
      .sort((a, b) => b.gmv - a.gmv)
      .slice(0, 5)
      .map((vendor, index) => ({ rank: index + 1, ...vendor }));

    const topBuyers = Object.values(buyerMap)
      .sort((a, b) => b.spent - a.spent)
      .slice(0, 5)
      .map((buyer, index) => ({ rank: index + 1, ...buyer }));

    const [yesterdayUsers, todayUsers] = await Promise.all([
      User.aggregate([
        { $match: { createdAt: { $gte: yesterdayStart, $lt: todayStart } } },
        { $group: { _id: '$role', count: { $sum: 1 } } },
      ]),
      User.aggregate([
        { $match: { createdAt: { $gte: todayStart } } },
        { $group: { _id: '$role', count: { $sum: 1 } } },
      ]),
    ]);

    const yesterdayRoleCounts = Object.fromEntries(yesterdayUsers.map((entry) => [entry._id, entry.count]));
    const todayRoleCounts = Object.fromEntries(todayUsers.map((entry) => [entry._id, entry.count]));
    const newVendorsYesterday = yesterdayRoleCounts.vendor || 0;
    const newBuyersYesterday = yesterdayRoleCounts.buyer || 0;
    const newVendorsToday = todayRoleCounts.vendor || 0;
    const newBuyersToday = todayRoleCounts.buyer || 0;

    const gmvTrend = gmvYesterday > 0 ? Math.round(((gmvToday - gmvYesterday) / gmvYesterday) * 100) : gmvToday > 0 ? 100 : 0;
    const revenueTrend = yesterdayRevenue > 0 ? Math.round(((todayRevenue - yesterdayRevenue) / yesterdayRevenue) * 100) : todayRevenue > 0 ? 100 : 0;
    const ordersTrend = ordersYesterday > 0 ? Math.round(((ordersToday - ordersYesterday) / ordersYesterday) * 100) : ordersToday > 0 ? 100 : 0;
    const vendorsTrend = newVendorsYesterday > 0 ? Math.round(((newVendorsToday - newVendorsYesterday) / newVendorsYesterday) * 100) : newVendorsToday > 0 ? 100 : 0;
    const buyersTrend = newBuyersYesterday > 0 ? Math.round(((newBuyersToday - newBuyersYesterday) / newBuyersYesterday) * 100) : newBuyersToday > 0 ? 100 : 0;

    const activeUsersNow = await User.countDocuments({
      lastActive: { $gte: new Date(Date.now() - 5 * 60 * 1000) },
      role: { $in: ['buyer', 'vendor'] },
    });

    res.json({
      overview: {
        gmvAllTime: totalGMVResult[0]?.total || 0,
        platformRevenueAllTime,
        totalOrders: totalOrdersCount,
        activeVendors: vendorCount,
        activeBuyers: buyerCount,
        pendingWithdrawalsCount,
        pendingWithdrawalsAmount,
      },
      today: {
        gmvToday,
        ordersToday,
        revenueToday: todayRevenue,
      },
      yesterday: {
        gmvYesterday,
        ordersYesterday,
        revenueYesterday,
      },
      activeUsersNow,
      moneyFlow: {
        vendorEarnings,
        escrowTotal,
        platformBalance: platformRevenueAllTime,
      },
      revenueTimeline,
      recentActivity: recentOrders.slice(0, 5).map((order) => ({
        type: 'order',
        message: `Order #${order.orderId} - NGN ${(order.total || 0).toLocaleString()}`,
        time: new Date(order.createdAt).toLocaleString('en-NG', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
        }),
        link: `/admin/order/${order.orderId}`,
      })),
      topVendors,
      topBuyers,
      trends: {
        gmv: gmvTrend,
        revenue: revenueTrend,
        orders: ordersTrend,
        activeVendors: vendorsTrend,
        activeBuyers: buyersTrend,
      },
    });
  } catch (error) {
    console.error('Admin Dashboard Error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

module.exports = { getAdminDashboard };
