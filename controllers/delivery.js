const mongoose = require("mongoose");
const DeliveryProfile = require("../models/DeliveryProfile");
const logger = require("../middlewares/logger");

const getDeliveryProfiles = async (req, res) => {
  try {
    const profiles = await DeliveryProfile.find({ vendor: req.user._id })
      .sort({ createdAt: -1 })
      .lean(); 

    res.status(200).json(profiles);
  } catch (err) {
    logger.error({
      message: "Failed to fetch delivery profiles",
      error: err.message,
      userId: req.user?._id,
    });
    res.status(500).json({ message: "Failed to fetch profiles" });
  }
};

const getDeliveryProfileById = async (req, res) => {
  try {
    const profile = await DeliveryProfile.findOne({
      _id: req.params.id,
      vendor: req.user._id,
    }).lean();

    if (!profile) {
      return res.status(404).json({ message: "Profile not found" });
    }

    res.status(200).json(profile);
  } catch (err) {
    logger.error({
      message: "Failed to fetch delivery profile",
      error: err.message,
      profileId: req.params.id,
    });
    res.status(500).json({ message: "Failed to fetch profile" });
  }
};

const createDeliveryProfile = async (req, res) => {
  try {
    const { name, deliveryTypes, deliveryDetails, pickupDetails } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({ message: "Profile name is required" });
    }

    const profile = new DeliveryProfile({
      vendor: req.user._id,
      name: name.trim(),
      deliveryTypes: deliveryTypes || [],
      deliveryDetails: deliveryDetails || {},
      pickupDetails: pickupDetails || {},
    });

    await profile.save();

    res.status(201).json(profile);
  } catch (err) {
    logger.error({
      message: "Failed to create delivery profile",
      error: err.message,
      userId: req.user?._id,
    });
    res.status(500).json({ message: "Failed to save profile" });
  }
};

const updateDeliveryProfile = async (req, res) => {
  try {
    const { name, deliveryTypes, deliveryDetails, pickupDetails } = req.body;

    const profile = await DeliveryProfile.findOneAndUpdate(
      { _id: req.params.id, vendor: req.user._id },
      {
        name: name?.trim() || undefined,
        deliveryTypes,
        deliveryDetails,
        pickupDetails,
        updatedAt: Date.now(),
      },
      { new: true, runValidators: true }
    );

    if (!profile) {
      return res.status(404).json({ message: "Profile not found" });
    }

    res.status(200).json(profile);
  } catch (err) {
    logger.error({
      message: "Failed to update delivery profile",
      error: err.message,
      profileId: req.params.id,
    });
    res.status(500).json({ message: "Failed to update profile" });
  }
};

const deleteDeliveryProfile = async (req, res) => {
  try {
    const profile = await DeliveryProfile.findOneAndDelete({
      _id: req.params.id,
      vendor: req.user._id,
    });

    if (!profile) {
      return res.status(404).json({ message: "Profile not found" });
    }

    res.status(200).json({ message: "Profile deleted successfully" });
  } catch (err) {
    logger.error({
      message: "Failed to delete delivery profile",
      error: err.message,
      profileId: req.params.id,
    });
    res.status(500).json({ message: "Failed to delete profile" });
  }
};

module.exports = {
  getDeliveryProfiles,
  getDeliveryProfileById,
  createDeliveryProfile,
  updateDeliveryProfile,
  deleteDeliveryProfile,
};