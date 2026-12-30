const Route = require("../models/Route");

async function acquirePermit(route) {
  if (!route.circuitBreaker?.enabled) {
    return {
      allowed: true,
      bypassed: true,
      state: "DISABLED",
      isProbe: false,
      retryAfterSec: 0,
    };
  }

  const currentState = route.runtimeState?.cbState || "CLOSED";
  if (currentState === "CLOSED") {
    return {
      allowed: true,
      bypassed: false,
      state: "CLOSED",
      isProbe: false,
      retryAfterSec: 0,
    };
  }

  const now = new Date();

  if (currentState === "OPEN") {
    const transitioned = await Route.findOneAndUpdate(
      {
        _id: route._id,
        "runtimeState.cbState": "OPEN",
        $expr: {
          $gte: [
            {
              $subtract: [
                now,
                { $ifNull: ["$runtimeState.openedAt", new Date(0)] },
              ],
            },
            "$circuitBreaker.cooldownMs",
          ],
        },
      },
      {
        $set: {
          "runtimeState.cbState": "HALF_OPEN",
          "runtimeState.halfOpenInFlight": 1,
        },
      },
      {
        returnDocument: "after",
        projection: { runtimeState: 1 },
      }
    ).lean();

    if (transitioned) {
      return {
        allowed: true,
        bypassed: false,
        state: "HALF_OPEN",
        isProbe: true,
        retryAfterSec: 0,
      };
    }
  }

  const probeAcquired = await Route.findOneAndUpdate(
    {
      _id: route._id,
      "runtimeState.cbState": "HALF_OPEN",
      $expr: {
        $lt: [
          { $ifNull: ["$runtimeState.halfOpenInFlight", 0] },
          "$circuitBreaker.halfOpenMaxProbes",
        ],
      },
    },
    {
      $inc: { "runtimeState.halfOpenInFlight": 1 },
    },
    {
      returnDocument: "after",
      projection: { runtimeState: 1 },
    }
  ).lean();

  if (probeAcquired) {
    return {
      allowed: true,
      bypassed: false,
      state: "HALF_OPEN",
      isProbe: true,
      retryAfterSec: 0,
    };
  }

  const fresh = await Route.findById(route._id)
    .select("circuitBreaker runtimeState")
    .lean();

  if (!fresh) {
    return {
      routeMissing: true,
      allowed: false,
      bypassed: false,
      state: "UNKNOWN",
      isProbe: false,
      retryAfterSec: 1,
    };
  }

  if (!fresh.circuitBreaker?.enabled) {
    return {
      allowed: true,
      bypassed: true,
      state: "DISABLED",
      isProbe: false,
      retryAfterSec: 0,
    };
  }

  if (fresh.runtimeState?.cbState === "CLOSED") {
    return {
      allowed: true,
      bypassed: false,
      state: "CLOSED",
      isProbe: false,
      retryAfterSec: 0,
    };
  }

  const cooldownMs = fresh.circuitBreaker?.cooldownMs ?? 15000;
  const openedAtMs = fresh.runtimeState?.openedAt
    ? new Date(fresh.runtimeState.openedAt).getTime()
    : 0;
  const remainingMs = Math.max(0, cooldownMs - (now.getTime() - openedAtMs));
  const retryAfterSec = Math.max(1, Math.ceil(remainingMs / 1000));

  return {
    allowed: false,
    bypassed: false,
    state: fresh.runtimeState?.cbState || "OPEN",
    isProbe: false,
    retryAfterSec,
  };
}

async function recordSuccess(routeId, { isProbe = false } = {}) {
  const now = new Date();

  if (isProbe) {
    const updated = await Route.findOneAndUpdate(
      { _id: routeId, "runtimeState.cbState": "HALF_OPEN" },
      {
        $set: {
          "runtimeState.cbState": "CLOSED",
          "runtimeState.consecutiveFailures": 0,
          "runtimeState.openedAt": null,
          "runtimeState.halfOpenInFlight": 0,
          "runtimeState.lastSuccessAt": now,
        },
      },
      {
        returnDocument: "after",
        projection: { "runtimeState.cbState": 1 },
      }
    ).lean();

    return updated?.runtimeState?.cbState || "CLOSED";
  }

  await Route.updateOne(
    { _id: routeId, "runtimeState.cbState": "CLOSED" },
    {
      $set: {
        "runtimeState.consecutiveFailures": 0,
        "runtimeState.lastSuccessAt": now,
      },
    }
  );

  return "CLOSED";
}

async function recordFailure(routeId, { isProbe = false } = {}) {
  const now = new Date();

  if (isProbe) {
    const updated = await Route.findOneAndUpdate(
      { _id: routeId, "runtimeState.cbState": "HALF_OPEN" },
      {
        $set: {
          "runtimeState.cbState": "OPEN",
          "runtimeState.openedAt": now,
          "runtimeState.lastFailureAt": now,
          "runtimeState.halfOpenInFlight": 0,
        },
        $inc: { "runtimeState.consecutiveFailures": 1 },
      },
      {
        returnDocument: "after",
        projection: { "runtimeState.cbState": 1 },
      }
    ).lean();

    return updated?.runtimeState?.cbState || "OPEN";
  }

  const nextFailuresExpr = {
    $add: [{ $ifNull: ["$runtimeState.consecutiveFailures", 0] }, 1],
  };
  const shouldOpenExpr = {
    $gte: [nextFailuresExpr, "$circuitBreaker.failureThreshold"],
  };

  const updated = await Route.findOneAndUpdate(
    { _id: routeId, "runtimeState.cbState": "CLOSED" },
    [
      {
        $set: {
          "runtimeState.consecutiveFailures": nextFailuresExpr,
          "runtimeState.lastFailureAt": now,
          "runtimeState.cbState": {
            $cond: [shouldOpenExpr, "OPEN", "CLOSED"],
          },
          "runtimeState.openedAt": {
            $cond: [shouldOpenExpr, now, "$runtimeState.openedAt"],
          },
        },
      },
    ],
    {
      returnDocument: "after",
      updatePipeline: true,
      projection: { "runtimeState.cbState": 1 },
    }
  ).lean();

  return updated?.runtimeState?.cbState || "OPEN";
}

async function releaseProbe(routeId) {
  const updated = await Route.findOneAndUpdate(
    {
      _id: routeId,
      "runtimeState.cbState": "HALF_OPEN",
      "runtimeState.halfOpenInFlight": { $gt: 0 },
    },
    {
      $inc: { "runtimeState.halfOpenInFlight": -1 },
    },
    {
      returnDocument: "after",
      projection: { "runtimeState.cbState": 1 },
    }
  ).lean();

  return updated?.runtimeState?.cbState || "HALF_OPEN";
}

module.exports = {
  acquirePermit,
  recordSuccess,
  recordFailure,
  releaseProbe,
};
