const Store = require("../models/Store");
const Product = require("../models/Product");

const slugify = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

const buildProductSlug = (product) =>
  `${slugify(product.name)}-${product._id.toString()}`;

const getStoreSlugsForSSG = async (req, res) => {
  try {
    const stores = await Store.find(
      { status: "active" }, // or whatever flag you use
      { subdomain: 1, _id: 0 }
    )
      .limit(1000) // protect build time
      .lean();

    const slugs = stores.map((s) => s.subdomain).filter(Boolean);

    res.status(200).json({ slugs });
  } catch (error) {
    console.error("SSG store slug fetch failed:", error);
    res.status(500).json({ slugs: [] });
  }
};

const getProductSlugsForSSG = async (req, res) => {
  try {
    const products = await Product.find(
      { status: "active" },
      { _id: 1, name: 1 }
    )
      .sort({ views: -1 }) // optional: prioritize popular products
      .limit(1000)
      .lean();

    const slugs = products.map((p) => buildProductSlug(p));

    res.status(200).json({ slugs });
  } catch (error) {
    console.error("SSG product slug fetch failed:", error);
    res.status(500).json({ slugs: [] });
  }
};

module.exports = { getStoreSlugsForSSG, getProductSlugsForSSG };
