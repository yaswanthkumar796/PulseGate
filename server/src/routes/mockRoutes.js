const express = require("express");
const { redactHeaders } = require("../utils/sanitize");

const router = express.Router();

function clampInt(rawValue, min, max, fallback) {
  if (rawValue === undefined) {
    return fallback;
  }
  const parsed = Number.parseInt(String(rawValue), 10);
  if (Number.isNaN(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function clampFloat(rawValue, min, max, fallback) {
  if (rawValue === undefined) {
    return fallback;
  }
  const parsed = Number.parseFloat(String(rawValue));
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

router.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    service: "pulsegate-mock",
    endpoints: [
      {
        path: "/mock/echo",
        methods: "ALL",
        queryParams: ["status (200..599, default 200)"],
      },
      {
        path: "/mock/flaky",
        methods: "ALL",
        queryParams: [
          "failRate (0..1, default 0.5)",
          "failStatus (400..599, default 503)",
          "force (fail | ok)",
        ],
      },
      {
        path: "/mock/slow",
        methods: "ALL",
        queryParams: ["delayMs (0..15000, default 1500)"],
      },
    ],
  });
});

router.use("/echo", (req, res) => {
  const status = clampInt(req.query.status, 200, 599, 200);

  res.status(status).json({
    success: status < 400,
    mock: "echo",
    method: req.method,
    originalUrl: req.originalUrl,
    subpath: req.path,
    query: req.query,
    headers: redactHeaders(req.headers),
    body: req.body ?? null,
    timestamp: new Date().toISOString(),
  });
});

router.use("/flaky", (req, res) => {
  const failRate = clampFloat(req.query.failRate, 0, 1, 0.5);
  const failStatus = clampInt(req.query.failStatus, 400, 599, 503);
  const force =
    typeof req.query.force === "string"
      ? req.query.force.toLowerCase()
      : undefined;

  let shouldFail;
  if (force === "fail") {
    shouldFail = true;
  } else if (force === "ok") {
    shouldFail = false;
  } else {
    shouldFail = Math.random() < failRate;
  }

  if (shouldFail) {
    return res.status(failStatus).json({
      success: false,
      mock: "flaky",
      message: "Simulated upstream failure",
      timestamp: new Date().toISOString(),
    });
  }

  return res.status(200).json({
    success: true,
    mock: "flaky",
    message: "Upstream responded normally",
    timestamp: new Date().toISOString(),
  });
});

router.use("/slow", (req, res) => {
  const delayMs = clampInt(req.query.delayMs, 0, 15000, 1500);
  let finished = false;

  const timer = setTimeout(() => {
    if (finished || res.headersSent) {
      return;
    }
    finished = true;
    res.status(200).json({
      success: true,
      mock: "slow",
      delayMs,
      timestamp: new Date().toISOString(),
    });
  }, delayMs);

  res.on("close", () => {
    if (!res.writableEnded && !finished) {
      finished = true;
      clearTimeout(timer);
    }
  });
});

module.exports = router;
