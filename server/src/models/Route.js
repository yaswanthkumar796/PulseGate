const mongoose = require("mongoose");

const rateLimitSchema = new mongoose.Schema(
  {
    enabled: {
      type: Boolean,
      default: true,
    },
    capacity: {
      type: Number,
      default: 10,
      min: 1,
      max: 10000,
      validate: {
        validator: Number.isInteger,
        message: "{PATH} must be an integer",
      },
    },
    refillPerSec: {
      type: Number,
      default: 2,
      min: 0.1,
      max: 1000,
    },
  },
  { _id: false }
);

const circuitBreakerSchema = new mongoose.Schema(
  {
    enabled: {
      type: Boolean,
      default: true,
    },
    failureThreshold: {
      type: Number,
      default: 5,
      min: 1,
      max: 100,
      validate: {
        validator: Number.isInteger,
        message: "{PATH} must be an integer",
      },
    },
    cooldownMs: {
      type: Number,
      default: 15000,
      min: 1000,
      max: 300000,
      validate: {
        validator: Number.isInteger,
        message: "{PATH} must be an integer",
      },
    },
    halfOpenMaxProbes: {
      type: Number,
      default: 1,
      min: 1,
      max: 5,
      validate: {
        validator: Number.isInteger,
        message: "{PATH} must be an integer",
      },
    },
  },
  { _id: false }
);

const runtimeStateSchema = new mongoose.Schema(
  {
    tokens: {
      type: Number,
      default: 10,
    },
    lastRefillAt: {
      type: Date,
      default: Date.now,
    },
    cbState: {
      type: String,
      enum: ["CLOSED", "OPEN", "HALF_OPEN"],
      default: "CLOSED",
    },
    consecutiveFailures: {
      type: Number,
      default: 0,
    },
    openedAt: {
      type: Date,
      default: null,
    },
    halfOpenInFlight: {
      type: Number,
      default: 0,
    },
    lastFailureAt: {
      type: Date,
      default: null,
    },
    lastSuccessAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const routeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      minlength: 2,
      maxlength: 50,
    },
    targetBaseUrl: {
      type: String,
      required: true,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    timeoutMs: {
      type: Number,
      default: 5000,
      min: 200,
      max: 30000,
      validate: {
        validator: Number.isInteger,
        message: "{PATH} must be an integer",
      },
    },
    stripPrefix: {
      type: Boolean,
      default: true,
    },
    rateLimit: {
      type: rateLimitSchema,
      default: () => ({}),
    },
    circuitBreaker: {
      type: circuitBreakerSchema,
      default: () => ({}),
    },
    runtimeState: {
      type: runtimeStateSchema,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

routeSchema.index({ isActive: 1, createdAt: -1 });

module.exports = mongoose.model("Route", routeSchema);
