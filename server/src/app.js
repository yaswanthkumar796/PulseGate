const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const mongoose = require("mongoose");
const env = require("./config/env");
const AppError = require("./utils/AppError");
const errorHandler = require("./middleware/errorHandler");

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_URL,
  })
);

if (env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

app.use(express.json({ limit: "256kb" }));

app.get("/api/health", (req, res) => {
  const dbState = mongoose.STATES[mongoose.connection.readyState] || "unknown";

  res.status(200).json({
    success: true,
    service: "pulsegate",
    uptimeSeconds: Math.floor(process.uptime()),
    dbState,
  });
});

app.use((req, res, next) => {
  next(
    new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`, "NOT_FOUND")
  );
});

app.use(errorHandler);

module.exports = app;
