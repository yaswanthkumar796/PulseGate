const env = require("../config/env");
const AppError = require("../utils/AppError");

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const requestId = req.headers["x-request-id"] || null;

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.message,
      errors: err.details || null,
      requestId,
    });
  }

  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      success: false,
      code: "INVALID_JSON",
      message: "Malformed JSON request body",
      errors: null,
      requestId,
    });
  }

  if (err.name === "ValidationError") {
    const errors = Object.values(err.errors || {}).map((item) => ({
      path: item.path,
      message: item.message,
    }));

    return res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: "Database validation failed",
      errors,
      requestId,
    });
  }

  if (err.name === "CastError") {
    return res.status(400).json({
      success: false,
      code: "INVALID_ID",
      message: `Invalid ${err.path}: ${err.value}`,
      errors: [{ path: err.path, message: err.message }],
      requestId,
    });
  }

  if (err.code === 11000) {
    const conflictField = Object.keys(
      err.keyPattern || err.keyValue || {}
    )[0];

    return res.status(409).json({
      success: false,
      code: "DUPLICATE_KEY",
      message: conflictField
        ? `Duplicate value for field: ${conflictField}`
        : "Duplicate key error",
      errors: conflictField
        ? [{ path: conflictField, message: "Already exists" }]
        : null,
      requestId,
    });
  }

  const isProd = env.NODE_ENV === "production";
  if (!isProd) {
    console.error(err);
  }

  return res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    message: isProd
      ? "Internal server error"
      : err.message || "Internal server error",
    errors: null,
    requestId,
  });
}

module.exports = errorHandler;
