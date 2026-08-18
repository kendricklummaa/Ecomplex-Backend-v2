// controllers/feeController.js
const logger = require('../middlewares/logger');
const Fee = require('../models/Fee');

const getFees = async (req, res) => {
  try {
    // Simply fetch existing fees
    const generalFees = await Fee.find({ type: 'general' }).sort({ min: 1 });
    const foodFees = await Fee.find({ type: 'food' }).sort({ min: 1 });

    // Format max: convert Infinity → 'Infinity' string for frontend
    const formatFees = (fees) =>
      fees.map((f) => ({
        ...f.toObject(),
        max: f.max === Infinity ? 'Infinity' : f.max,
      }));

    res.json({
      general: formatFees(generalFees),
      food: formatFees(foodFees),
    });
  } catch (error) {
    logger.error(`Get fees failed: ${error.message}`);
    res.status(500).json({ message: 'Failed to fetch fees' });
  }
};

const updateFees = async (req, res) => {
  try {
    const { general, food } = req.body;

    const validateTier = (tier, index, tierName) => {
      const { min, max, fee } = tier;

      if (typeof min !== 'number' || min < 0) {
        throw new Error(`Invalid min value in ${tierName} tier ${index + 1}`);
      }
      if (typeof fee !== 'number' || fee < 0) {
        throw new Error(`Invalid fee value in ${tierName} tier ${index + 1}`);
      }

      const effectiveMax = max === null || max === undefined || max === 'Infinity' ? Infinity : max;
      if (typeof effectiveMax !== 'number' && effectiveMax !== Infinity) {
        throw new Error(`Invalid max value in ${tierName} tier ${index + 1}`);
      }
      if (effectiveMax !== Infinity && min >= effectiveMax) {
        throw new Error(`Min must be less than max in ${tierName} tier ${index + 1}`);
      }

      return effectiveMax;
    };

    // Update general fees if sent
    if (general !== undefined) {
      if (!Array.isArray(general) || general.length === 0) {
        return res.status(400).json({ message: 'General fees must be a non-empty array' });
      }

      const generalMaxes = [];
      for (let i = 0; i < general.length; i++) {
        const effectiveMax = validateTier(general[i], i, 'general');
        if (i > 0 && generalMaxes[i - 1] !== Infinity && generalMaxes[i - 1] >= general[i].min) {
          return res.status(400).json({ message: `Overlapping ranges in general fees at tier ${i + 1}` });
        }
        generalMaxes.push(effectiveMax);
      }

      await Fee.deleteMany({ type: 'general' });
      const sanitizedGeneral = general.map((f) => ({
        type: 'general',
        min: f.min,
        fee: f.fee,
        max: f.max === null || f.max === undefined || f.max === 'Infinity' ? Infinity : f.max,
      }));
      await Fee.insertMany(sanitizedGeneral);
    }

    // Update food fees if sent
    if (food !== undefined) {
      if (!Array.isArray(food) || food.length === 0) {
        return res.status(400).json({ message: 'Food fees must be a non-empty array' });
      }

      const foodMaxes = [];
      for (let i = 0; i < food.length; i++) {
        const effectiveMax = validateTier(food[i], i, 'food');
        if (i > 0 && foodMaxes[i - 1] !== Infinity && foodMaxes[i - 1] >= food[i].min) {
          return res.status(400).json({ message: `Overlapping ranges in food fees at tier ${i + 1}` });
        }
        foodMaxes.push(effectiveMax);
      }

      await Fee.deleteMany({ type: 'food' });
      const sanitizedFood = food.map((f) => ({
        type: 'food',
        min: f.min,
        fee: f.fee,
        max: f.max === null || f.max === undefined || f.max === 'Infinity' ? Infinity : f.max,
      }));
      await Fee.insertMany(sanitizedFood);
    }

    if (general === undefined && food === undefined) {
      return res.status(400).json({ message: 'No fee data provided to update' });
    }

    res.json({ message: 'Fees updated successfully' });
  } catch (error) {
    logger.error(`Update fees failed: ${error.message}`);
    res.status(500).json({ message: error.message || 'Failed to update fees' });
  }
};

module.exports = { getFees, updateFees };




// const logger = require('../middlewares/logger');
// const Fee = require('../models/Fee');


// const getFees = async (req, res) => {
//   try {
//     let fees = await Fee.find().sort('min');
//     if (fees.length === 0) {
//       const defaultFees = [
//         { min: 0, max: 5000, fee: 250 },
//         { min: 5001, max: 49999, fee: 500 },
//         { min: 50000, max: 199999, fee: 1000 },
//         { min: 200000, max: Infinity, fee: 2000 },
//       ];
//       await Fee.insertMany(defaultFees);
//       fees = await Fee.find().sort('min');
//       logger.info('Initialized default fee structure');
//     }
//     // Convert null max to Infinity in response
//     fees = fees.map(fee => ({
//       ...fee._doc,
//       max: fee.max === null ? Infinity : fee.max,
//     }));
//     res.json(fees);
//   } catch (error) {
//     logger.error(`Get fees failed: ${error.message}`);
//     res.status(500).json({ message: 'Failed to fetch fees' });
//   }
// };

// const updateFees = async (req, res) => {
//   try {
//     const { fees } = req.body;
//     if (!Array.isArray(fees) || fees.length === 0) {
//       return res.status(400).json({ message: 'Fees array is required and cannot be empty' });
//     }

//     for (let i = 0; i < fees.length; i++) {
//       const { min, max, fee } = fees[i];
//       if (typeof min !== 'number' || min < 0) {
//         return res.status(400).json({ message: `Invalid min value for tier ${i + 1}` });
//       }
//       // Treat null or undefined max as Infinity
//       const effectiveMax = max === null || max === undefined ? Infinity : max;
//       if (typeof effectiveMax !== 'number' && effectiveMax !== Infinity) {
//         return res.status(400).json({ message: `Invalid max value for tier ${i + 1}` });
//       }
//       if (typeof fee !== 'number' || fee < 0) {
//         return res.status(400).json({ message: `Invalid fee value for tier ${i + 1}` });
//       }
//       if (effectiveMax !== Infinity && min >= effectiveMax) {
//         return res.status(400).json({ message: `Min must be less than max for tier ${i + 1}` });
//       }
//       if (i > 0 && fees[i - 1].max >= min && fees[i - 1].max !== Infinity) {
//         return res.status(400).json({ message: `Overlapping ranges detected at tier ${i + 1}` });
//       }
//     }

//     await Fee.deleteMany({});
//     // Ensure max is saved as Infinity if null
//     const sanitizedFees = fees.map(fee => ({
//       ...fee,
//       max: fee.max === null || fee.max === undefined ? Infinity : fee.max,
//     }));
//     await Fee.insertMany(sanitizedFees);
//     res.json({ message: 'Fees updated successfully' });
//   } catch (error) {
//     logger.error(`Update fees failed: ${error.message}`);
//     res.status(500).json({ message: 'Failed to update fees' });
//   }
// };

// module.exports = { getFees, updateFees };




