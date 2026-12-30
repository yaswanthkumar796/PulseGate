const dotenv = require("dotenv");
const { z } = require("zod");

dotenv.config();

const booleanString = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === "boolean") return val;
    return val.trim().toLowerCase() === "true";
  });

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  MONGO_URI: z
    .string({
      required_error: "MONGO_URI is required in environment variables.",
    })
    .trim()
    .min(1, "MONGO_URI cannot be empty."),
  CLIENT_URL: z.string().trim().min(1).default("http://localhost:5173"),
  ALLOW_LOCAL_UPSTREAMS: booleanString.default(true),
  LOG_BATCH_SIZE: z.coerce.number().int().positive().default(50),
  LOG_FLUSH_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${issues}`);
}

module.exports = parsed.data;
