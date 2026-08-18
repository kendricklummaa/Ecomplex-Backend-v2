//  routes/api/vendor/index
const cookieParser = require("cookie-parser");
const {
  getStoreBySubdomain,
  getProductBySlug,
  getNewArrivals,
} = require("../../../controllers/vendorController");
const { ensureVisitorId } = require("../../../middlewares/ensureVisitorId");

const router = require("express").Router();

router.use("/store", require("./stores"));
router.get(
  "/site/:subdomain",
  cookieParser(),
  ensureVisitorId,
  getStoreBySubdomain
);
router.get("/products/:value", getProductBySlug);
router.get("/product/new-arrivals", getNewArrivals);

module.exports = router;
