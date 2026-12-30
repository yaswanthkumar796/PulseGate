const express = require("express");
const validate = require("../middleware/validate");
const { metricsQuerySchema } = require("../validators/logValidator");
const { getOverviewMetrics } = require("../controllers/metricsController");

const router = express.Router();

router.get("/overview", validate({ query: metricsQuerySchema }), getOverviewMetrics);

module.exports = router;
