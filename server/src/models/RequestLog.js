const mongoose = require("mongoose");

const requestLogSchema = new mongoose.Schema(
  {
    requestId: {
      type: String,
      required: true,
      index: true,
    },
    routeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Route",
      required: true,
      index: true,
    },
    routeSlug: {
      type: String,
      required: true,
      index: true,
    },
    method: {
      type: String,
      required: true,
      uppercase: true,
    },
    path: {
      type: String,
      required: true,
    },
    targetUrl: {
      type: String,
      required: true,
    },
    decision: {
      type: String,
      enum: [
        "FORWARDED",
        "RATE_LIMITED",
        "CIRCUIT_OPEN",
        "UPSTREAM_ERROR",
        "TIMEOUT",
        "ROUTE_DISABLED",
        "SSRF_BLOCKED",
      ],
      required: true,
      index: true,
    },
    statusCode: {
      type: Number,
      required: true,
    },
    latencyMs: {
      type: Number,
      required: true,
      min: 0,
    },
    replayedFromId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RequestLog",
      default: null,
    },
    requestHeaders: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    responseHeaders: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    requestBody: {
      type: String,
      default: null,
    },
    responseBody: {
      type: String,
      default: null,
    },
    bodyTruncated: {
      type: Boolean,
      default: false,
    },
    responseSizeBytes: {
      type: Number,
      default: 0,
    },
    errorMessage: {
      type: String,
      default: null,
    },
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  }
);

requestLogSchema.index({ routeSlug: 1, createdAt: -1 });
requestLogSchema.index({ routeId: 1, decision: 1, createdAt: -1 });
requestLogSchema.index({ decision: 1, statusCode: 1, createdAt: -1 });
requestLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 604800 });

module.exports = mongoose.model("RequestLog", requestLogSchema);
