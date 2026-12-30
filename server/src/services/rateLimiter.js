const Route = require("../models/Route");

async function consumeToken(route) {
  if (!route.rateLimit?.enabled) {
    return {
      allowed: true,
      bypassed: true,
      limit: null,
      remaining: null,
      retryAfterSec: 0,
      resetAt: null,
    };
  }

  const now = new Date();

  const elapsedSec = {
    $max: [
      0,
      {
        $divide: [
          { $subtract: [now, { $ifNull: ["$runtimeState.lastRefillAt", now] }] },
          1000,
        ],
      },
    ],
  };

  const refilledTokensExpr = {
    $min: [
      "$rateLimit.capacity",
      {
        $add: [
          { $max: [0, { $ifNull: ["$runtimeState.tokens", "$rateLimit.capacity"] }] },
          { $multiply: [elapsedSec, "$rateLimit.refillPerSec"] },
        ],
      },
    ],
  };

  const updated = await Route.findOneAndUpdate(
    {
      _id: route._id,
      "rateLimit.enabled": true,
      $expr: { $gte: [refilledTokensExpr, 1] },
    },
    [
      {
        $set: {
          "runtimeState.tokens": { $subtract: [refilledTokensExpr, 1] },
          "runtimeState.lastRefillAt": {
            $max: [{ $ifNull: ["$runtimeState.lastRefillAt", now] }, now],
          },
        },
      },
    ],
    {
      returnDocument: "after",
      updatePipeline: true,
      projection: { rateLimit: 1, runtimeState: 1 },
    }
  ).lean();

  if (updated) {
    const capacity = updated.rateLimit.capacity;
    const refillPerSec = updated.rateLimit.refillPerSec;
    const tokens = updated.runtimeState.tokens;
    const missing = Math.max(0, capacity - tokens);
    const resetSec = refillPerSec > 0 ? Math.ceil(missing / refillPerSec) : 0;

    return {
      allowed: true,
      bypassed: false,
      limit: capacity,
      remaining: Math.floor(tokens),
      retryAfterSec: 0,
      resetAt: new Date(now.getTime() + resetSec * 1000),
    };
  }

  const fresh = await Route.findById(route._id)
    .select("rateLimit runtimeState")
    .lean();

  if (!fresh) {
    return { routeMissing: true, allowed: false };
  }

  if (!fresh.rateLimit?.enabled) {
    return {
      allowed: true,
      bypassed: true,
      limit: null,
      remaining: null,
      retryAfterSec: 0,
      resetAt: null,
    };
  }

  const lastRefillAt = fresh.runtimeState?.lastRefillAt
    ? new Date(fresh.runtimeState.lastRefillAt)
    : now;
  const elapsed = Math.max(0, (now.getTime() - lastRefillAt.getTime()) / 1000);
  const baseTokens = Math.max(
    0,
    fresh.runtimeState?.tokens ?? fresh.rateLimit.capacity
  );
  const available = Math.min(
    fresh.rateLimit.capacity,
    baseTokens + elapsed * fresh.rateLimit.refillPerSec
  );
  const deficit = Math.max(0.001, 1 - available);
  const retryAfterSec = Math.max(
    1,
    Math.ceil(deficit / fresh.rateLimit.refillPerSec)
  );

  return {
    allowed: false,
    bypassed: false,
    limit: fresh.rateLimit.capacity,
    remaining: 0,
    retryAfterSec,
    resetAt: new Date(now.getTime() + retryAfterSec * 1000),
  };
}

module.exports = {
  consumeToken,
};
