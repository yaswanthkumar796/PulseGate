const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const mongoose = require("mongoose");
const env = require("./config/env");
const AppError = require("./utils/AppError");
const errorHandler = require("./middleware/errorHandler");
const mockRoutes = require("./routes/mockRoutes");
const routeRoutes = require("./routes/routeRoutes");
const metricsRoutes = require("./routes/metricsRoutes");
const logRoutes = require("./routes/logRoutes");
const gatewayRoutes = require("./routes/gatewayRoutes");
const logBatcher = require("./services/logBatcher");

const app = express();

app.use((req, res, next) => {
  const incoming = req.headers["x-request-id"];
  const isSafe =
    typeof incoming === "string" &&
    incoming.trim().length > 0 &&
    incoming.trim().length <= 128 &&
    /^[a-zA-Z0-9._-]+$/.test(incoming.trim());

  const requestId = isSafe ? incoming.trim() : crypto.randomUUID();
  req.headers["x-request-id"] = requestId;
  res.setHeader("X-Request-ID", requestId);
  next();
});

app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_URL,
    exposedHeaders: [
      "X-Request-ID",
      "X-PulseGate-Decision",
      "X-PulseGate-Circuit",
      "X-PulseGate-Latency-Ms",
      "X-RateLimit-Limit",
      "X-RateLimit-Remaining",
      "Retry-After",
    ],
  })
);

if (env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

app.use("/gateway", gatewayRoutes);

app.use(express.json({ limit: "256kb" }));

app.get("/api/health", (req, res) => {
  const dbState = mongoose.STATES[mongoose.connection.readyState] || "unknown";

  res.status(200).json({
    success: true,
    service: "pulsegate",
    uptimeSeconds: Math.floor(process.uptime()),
    dbState,
    logBatcher: logBatcher.getStats(),
  });
});

app.use("/mock", mockRoutes);
app.use("/api/routes", routeRoutes);
app.use("/api/metrics", metricsRoutes);
app.use("/api/logs", logRoutes);

app.use((req, res, next) => {
  next(
    new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`, "NOT_FOUND")
  );
});

app.use(errorHandler);

module.exports = app;
