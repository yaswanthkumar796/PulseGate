const AppError = require("../utils/AppError");

function validate({ body, query, params } = {}) {
  return (req, res, next) => {
    const errors = [];
    const validated = {};

    const targets = [
      { key: "params", schema: params, value: req.params },
      { key: "query", schema: query, value: req.query },
      { key: "body", schema: body, value: req.body },
    ];

    for (const { key, schema, value } of targets) {
      if (!schema) {
        continue;
      }

      const result = schema.safeParse(value);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            path: issue.path.length > 0 ? issue.path.join(".") : key,
            message: issue.message,
          });
        }
      } else {
        validated[key] = result.data;
      }
    }

    if (errors.length > 0) {
      return next(
        new AppError(400, "Validation failed", "VALIDATION_ERROR", errors)
      );
    }

    req.validated = validated;
    return next();
  };
}

module.exports = validate;
