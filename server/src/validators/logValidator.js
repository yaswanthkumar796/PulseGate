const { z } = require("zod");

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const isoDateString = z
  .string()
  .trim()
  .refine(
    (val) => !Number.isNaN(Date.parse(val)),
    "Invalid ISO datetime string"
  );

const metricsQuerySchema = z.object({
  window: z.enum(["5m", "15m", "1h", "6h", "24h", "7d"]).default("1h"),
  routeSlug: z
    .string()
    .trim()
    .toLowerCase()
    .max(50)
    .regex(
      SLUG_REGEX,
      "routeSlug must contain only lowercase alphanumeric characters and single hyphens"
    )
    .optional(),
  bucketMinutes: z.coerce.number().int().min(1).max(60).optional(),
});

const listLogsQuerySchema = z.object({
  routeSlug: z.string().trim().toLowerCase().max(50).optional(),
  decision: z
    .enum([
      "FORWARDED",
      "RATE_LIMITED",
      "CIRCUIT_OPEN",
      "UPSTREAM_ERROR",
      "TIMEOUT",
      "ROUTE_DISABLED",
      "SSRF_BLOCKED",
    ])
    .optional(),
  method: z.string().trim().toUpperCase().max(10).optional(),
  statusGroup: z.enum(["2xx", "3xx", "4xx", "5xx"]).optional(),
  replayedOnly: z.enum(["true", "false"]).optional(),
  search: z.string().trim().max(80).optional(),
  from: isoDateString.optional(),
  to: isoDateString.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const logIdParamSchema = z.object({
  id: z.string().trim().regex(OBJECT_ID_REGEX, "Invalid log ID format"),
});

const clearLogsQuerySchema = z.object({
  routeSlug: z.string().trim().toLowerCase().max(50).optional(),
});

module.exports = {
  metricsQuerySchema,
  listLogsQuerySchema,
  logIdParamSchema,
  clearLogsQuerySchema,
};
