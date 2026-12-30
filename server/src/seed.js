const env = require("./config/env");
const { connectDB, disconnectDB } = require("./config/db");
const Route = require("./models/Route");
const { assertSafeTargetUrl } = require("./utils/urlGuard");

const demoRoutes = [
  {
    name: "Echo Demo",
    slug: "echo-demo",
    targetBaseUrl: `http://127.0.0.1:${env.PORT}/mock/echo`,
    timeoutMs: 5000,
    rateLimit: { enabled: true, capacity: 10, refillPerSec: 2 },
    circuitBreaker: {
      enabled: true,
      failureThreshold: 5,
      cooldownMs: 15000,
      halfOpenMaxProbes: 1,
    },
  },
  {
    name: "Flaky Demo",
    slug: "flaky-demo",
    targetBaseUrl: `http://127.0.0.1:${env.PORT}/mock/flaky`,
    timeoutMs: 5000,
    rateLimit: { enabled: true, capacity: 20, refillPerSec: 5 },
    circuitBreaker: {
      enabled: true,
      failureThreshold: 3,
      cooldownMs: 10000,
      halfOpenMaxProbes: 1,
    },
  },
  {
    name: "Slow Demo",
    slug: "slow-demo",
    targetBaseUrl: `http://127.0.0.1:${env.PORT}/mock/slow`,
    timeoutMs: 1200,
    rateLimit: { enabled: true, capacity: 15, refillPerSec: 3 },
    circuitBreaker: {
      enabled: true,
      failureThreshold: 3,
      cooldownMs: 12000,
      halfOpenMaxProbes: 1,
    },
  },
];

async function seed() {
  await connectDB();

  try {
    const seededSlugs = [];

    for (const item of demoRoutes) {
      const safeUrl = await assertSafeTargetUrl(item.targetBaseUrl);

      await Route.findOneAndUpdate(
        { slug: item.slug },
        {
          $set: {
            name: item.name,
            slug: item.slug,
            targetBaseUrl: safeUrl,
            isActive: true,
            timeoutMs: item.timeoutMs,
            stripPrefix: true,
            rateLimit: item.rateLimit,
            circuitBreaker: item.circuitBreaker,
          },
          $setOnInsert: {
            runtimeState: {
              tokens: item.rateLimit.capacity,
              lastRefillAt: new Date(),
              cbState: "CLOSED",
              consecutiveFailures: 0,
              openedAt: null,
              halfOpenInFlight: 0,
            },
          },
        },
        { upsert: true, new: true, runValidators: true }
      );

      seededSlugs.push(item.slug);
    }

    const totalCount = await Route.countDocuments();
    console.log(`Seeded routes: ${seededSlugs.join(", ")} (total routes in DB: ${totalCount})`);
  } finally {
    await disconnectDB();
  }
}

seed().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
