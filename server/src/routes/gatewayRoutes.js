const express = require("express");
const { proxyRequestHandler } = require("../services/proxyService");

const router = express.Router();

router.use("/:slug", proxyRequestHandler);

module.exports = router;
