const Route = require("../models/Route");
const RequestLog = require("../models/RequestLog");
const logBatcher = require("../services/logBatcher");

const WINDOW_CONFIG = {
  "5m": { ms: 5 * 60 * 1000, defaultBucketMin: 1 },
  "15m": { ms: 15 * 60 * 1000, defaultBucketMin: 1 },
  "1h": { ms: 60 * 60 * 1000, defaultBucketMin: 5 },
  "6h": { ms: 6 * 60 * 60 * 1000, defaultBucketMin: 15 },
  "24h": { ms: 24 * 60 * 60 * 1000, defaultBucketMin: 60 },
  "7d": { ms: 7 * 24 * 60 * 60 * 1000, defaultBucketMin: 360 },
};

function roundTo(value, decimals = 2) {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function computePercentile(sortedValues, p) {
  if (!sortedValues || sortedValues.length === 0) {
    return 0;
  }
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil(p * sortedValues.length) - 1)
  );
  return sortedValues[idx];
}

function buildErrorCond() {
  return {
    $or: [
      { $gte: ["$statusCode", 500] },
      { $in: ["$decision", ["UPSTREAM_ERROR", "TIMEOUT"]] },
    ],
  };
}

function buildStatusClassBranch() {
  return {
    $switch: {
      branches: [
        {
          case: {
            $and: [
              { $gte: ["$statusCode", 200] },
              { $lt: ["$statusCode", 300] },
            ],
          },
          then: "2xx",
        },
        {
          case: {
            $and: [
              { $gte: ["$statusCode", 300] },
              { $lt: ["$statusCode", 400] },
            ],
          },
          then: "3xx",
        },
        {
          case: {
            $and: [
              { $gte: ["$statusCode", 400] },
              { $lt: ["$statusCode", 500] },
            ],
          },
          then: "4xx",
        },
        {
          case: { $gte: ["$statusCode", 500] },
          then: "5xx",
        },
      ],
      default: "other",
    },
  };
}

async function runFacetAggregation(matchStage, bucketMs, usePercentile) {
  const errorCond = buildErrorCond();

  const summaryGroup = {
    _id: null,
    totalRequests: { $sum: 1 },
    forwardedCount: {
      $sum: { $cond: [{ $eq: ["$decision", "FORWARDED"] }, 1, 0] },
    },
    errorCount: { $sum: { $cond: [errorCond, 1, 0] } },
    rateLimitedCount: {
      $sum: { $cond: [{ $eq: ["$decision", "RATE_LIMITED"] }, 1, 0] },
    },
    circuitOpenCount: {
      $sum: { $cond: [{ $eq: ["$decision", "CIRCUIT_OPEN"] }, 1, 0] },
    },
    avgLatencyMs: { $avg: "$latencyMs" },
  };

  const byRouteGroup = {
    _id: "$routeSlug",
    total: { $sum: 1 },
    errors: { $sum: { $cond: [errorCond, 1, 0] } },
    rateLimited: {
      $sum: { $cond: [{ $eq: ["$decision", "RATE_LIMITED"] }, 1, 0] },
    },
    circuitOpen: {
      $sum: { $cond: [{ $eq: ["$decision", "CIRCUIT_OPEN"] }, 1, 0] },
    },
    avgLatencyMs: { $avg: "$latencyMs" },
  };

  const timeSeriesGroup = {
    _id: {
      $toDate: {
        $subtract: [
          { $toLong: "$createdAt" },
          { $mod: [{ $toLong: "$createdAt" }, bucketMs] },
        ],
      },
    },
    total: { $sum: 1 },
    errors: { $sum: { $cond: [errorCond, 1, 0] } },
    rateLimited: {
      $sum: { $cond: [{ $eq: ["$decision", "RATE_LIMITED"] }, 1, 0] },
    },
    circuitOpen: {
      $sum: { $cond: [{ $eq: ["$decision", "CIRCUIT_OPEN"] }, 1, 0] },
    },
    avgLatencyMs: { $avg: "$latencyMs" },
  };

  if (usePercentile) {
    summaryGroup.latencyPercentiles = {
      $percentile: {
        input: "$latencyMs",
        p: [0.5, 0.95, 0.99],
        method: "approximate",
      },
    };
    byRouteGroup.p95Arr = {
      $percentile: {
        input: "$latencyMs",
        p: [0.95],
        method: "approximate",
      },
    };
    timeSeriesGroup.p95Arr = {
      $percentile: {
        input: "$latencyMs",
        p: [0.95],
        method: "approximate",
      },
    };
  } else {
    summaryGroup.latencies = { $push: "$latencyMs" };
    byRouteGroup.latencies = { $push: "$latencyMs" };
    timeSeriesGroup.latencies = { $push: "$latencyMs" };
  }

  return RequestLog.aggregate([
    { $match: matchStage },
    {
      $facet: {
        summary: [{ $group: summaryGroup }],
        byDecision: [
          { $group: { _id: "$decision", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ],
        byStatusClass: [
          { $group: { _id: buildStatusClassBranch(), count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ],
        byRoute: [
          { $group: byRouteGroup },
          { $sort: { total: -1 } },
          { $limit: 20 },
        ],
        timeSeries: [
          { $group: timeSeriesGroup },
          { $sort: { _id: 1 } },
        ],
      },
    },
  ]);
}

async function getOverviewMetrics(req, res) {
  const { window, routeSlug, bucketMinutes: requestedBucketMin } =
    req.validated.query;

  const config = WINDOW_CONFIG[window] || WINDOW_CONFIG["1h"];
  const bucketMinutes = requestedBucketMin || config.defaultBucketMin;
  const bucketMs = bucketMinutes * 60 * 1000;
  const windowStart = new Date(Date.now() - config.ms);

  const matchStage = { createdAt: { $gte: windowStart } };
  if (routeSlug) {
    matchStage.routeSlug = routeSlug;
  }

  let facetResult;
  let usedFallback = false;

  try {
    const rows = await runFacetAggregation(matchStage, bucketMs, true);
    facetResult = rows[0] || {};
  } catch (err) {
    const msg = String(err.message || "");
    if (
      msg.includes("$percentile") ||
      err.code === 168 ||
      err.codeName === "InvalidPipelineOperator"
    ) {
      usedFallback = true;
      const rows = await runFacetAggregation(matchStage, bucketMs, false);
      facetResult = rows[0] || {};
    } else {
      throw err;
    }
  }

  const rawSummary = facetResult.summary?.[0] || null;
  const totalRequests = rawSummary?.totalRequests || 0;
  const forwardedCount = rawSummary?.forwardedCount || 0;
  const errorCount = rawSummary?.errorCount || 0;
  const rateLimitedCount = rawSummary?.rateLimitedCount || 0;
  const circuitOpenCount = rawSummary?.circuitOpenCount || 0;
  const avgLatencyMs = roundTo(rawSummary?.avgLatencyMs || 0, 2);

  let p50Ms = 0;
  let p95Ms = 0;
  let p99Ms = 0;

  if (rawSummary && totalRequests > 0) {
    if (!usedFallback && Array.isArray(rawSummary.latencyPercentiles)) {
      p50Ms = roundTo(rawSummary.latencyPercentiles[0] || 0, 2);
      p95Ms = roundTo(rawSummary.latencyPercentiles[1] || 0, 2);
      p99Ms = roundTo(rawSummary.latencyPercentiles[2] || 0, 2);
    } else if (Array.isArray(rawSummary.latencies)) {
      const sorted = [...rawSummary.latencies].sort((a, b) => a - b);
      p50Ms = roundTo(computePercentile(sorted, 0.5), 2);
      p95Ms = roundTo(computePercentile(sorted, 0.95), 2);
      p99Ms = roundTo(computePercentile(sorted, 0.99), 2);
    }
  }

  const windowSec = config.ms / 1000;
  const rps = roundTo(totalRequests / windowSec, 3);
  const errorRatePct =
    totalRequests > 0 ? roundTo((errorCount / totalRequests) * 100, 2) : 0;
  const throttleRatePct =
    totalRequests > 0
      ? roundTo((rateLimitedCount / totalRequests) * 100, 2)
      : 0;

  const byDecision = facetResult.byDecision || [];
  const byStatusClass = facetResult.byStatusClass || [];

  const byRoute = (facetResult.byRoute || []).map((item) => {
    let p95 = 0;
    if (!usedFallback && Array.isArray(item.p95Arr)) {
      p95 = roundTo(item.p95Arr[0] || 0, 2);
    } else if (Array.isArray(item.latencies)) {
      const sorted = [...item.latencies].sort((a, b) => a - b);
      p95 = roundTo(computePercentile(sorted, 0.95), 2);
    }

    return {
      routeSlug: item._id,
      total: item.total,
      errors: item.errors,
      rateLimited: item.rateLimited,
      circuitOpen: item.circuitOpen,
      avgLatencyMs: roundTo(item.avgLatencyMs || 0, 2),
      p95Ms: p95,
    };
  });

  const timeSeries = (facetResult.timeSeries || []).map((item) => {
    let p95 = 0;
    if (!usedFallback && Array.isArray(item.p95Arr)) {
      p95 = roundTo(item.p95Arr[0] || 0, 2);
    } else if (Array.isArray(item.latencies)) {
      const sorted = [...item.latencies].sort((a, b) => a - b);
      p95 = roundTo(computePercentile(sorted, 0.95), 2);
    }

    return {
      timestamp: item._id,
      total: item.total,
      errors: item.errors,
      rateLimited: item.rateLimited,
      circuitOpen: item.circuitOpen,
      avgLatencyMs: roundTo(item.avgLatencyMs || 0, 2),
      p95Ms: p95,
    };
  });

  const routeFilter = routeSlug ? { slug: routeSlug } : {};
  const routes = await Route.find(routeFilter)
    .select("name slug isActive targetBaseUrl rateLimit circuitBreaker runtimeState")
    .lean();

  res.status(200).json({
    success: true,
    data: {
      window,
      bucketMinutes,
      windowStart,
      summary: {
        totalRequests,
        rps,
        errorCount,
        errorRatePct,
        rateLimitedCount,
        throttleRatePct,
        circuitOpenCount,
        forwardedCount,
        avgLatencyMs,
        p50Ms,
        p95Ms,
        p99Ms,
      },
      byDecision,
      byStatusClass,
      byRoute,
      timeSeries,
      routes,
      logBatcher: logBatcher.getStats(),
    },
  });
}

module.exports = {
  getOverviewMetrics,
};
