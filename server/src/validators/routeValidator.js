const { z } = require("zod");

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const rateLimitSchema = z.object({
  enabled: z.boolean().optional(),
  capacity: z.number().int().min(1).max(10000).optional(),
  refillPerSec: z.number().min(0.1).max(1000).optional(),
});

const circuitBreakerSchema = z.object({
  enabled: z.boolean().optional(),
  failureThreshold: z.number().int().min(1).max(100).optional(),
  cooldownMs: z.number().int().min(1000).max(300000).optional(),
  halfOpenMaxProbes: z.number().int().min(1).max(5).optional(),
});

const createRouteSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(50)
    .regex(
      SLUG_REGEX,
      "Slug must contain only lowercase alphanumeric characters and single hyphens"
    ),
  targetBaseUrl: z
    .string()
    .trim()
    .refine(
      (val) => val.startsWith("http://") || val.startsWith("https://"),
      "targetBaseUrl must start with http:// or https://"
    ),
  isActive: z.boolean().optional(),
  timeoutMs: z.number().int().min(200).max(30000).optional(),
  stripPrefix: z.boolean().optional(),
  rateLimit: rateLimitSchema.optional(),
  circuitBreaker: circuitBreakerSchema.optional(),
});

const updateRateLimitSchema = rateLimitSchema.refine(
  (obj) => Object.keys(obj).length > 0,
  { message: "Provide at least one field to update" }
);

const updateCircuitBreakerSchema = circuitBreakerSchema.refine(
  (obj) => Object.keys(obj).length > 0,
  { message: "Provide at least one field to update" }
);

const updateRouteSchema = createRouteSchema
  .partial()
  .extend({
    rateLimit: updateRateLimitSchema.optional(),
    circuitBreaker: updateCircuitBreakerSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

const routeIdParamSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(OBJECT_ID_REGEX, "Invalid route ID format"),
});

const listRoutesQuerySchema = z.object({
  isActive: z.enum(["true", "false"]).optional(),
  search: z.string().trim().max(80).optional(),
});

const deleteRouteQuerySchema = z.object({
  purgeLogs: z.enum(["true", "false"]).optional(),
});

module.exports = {
  createRouteSchema,
  updateRouteSchema,
  routeIdParamSchema,
  listRoutesQuerySchema,
  deleteRouteQuerySchema,
};
