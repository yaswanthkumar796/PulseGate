const Route = require("../models/Route");
const RequestLog = require("../models/RequestLog");
const AppError = require("../utils/AppError");
const { assertSafeTargetUrl } = require("../utils/urlGuard");

function escapeRegex(input) {
  return String(input).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeTargetUrl(url) {
  return String(url).replace(/\/+$/, "");
}

async function listRoutes(req, res) {
  const { isActive, search } = req.validated?.query || {};
  const filter = {};

  if (isActive !== undefined) {
    filter.isActive = isActive === "true";
  }

  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { name: pattern },
      { slug: pattern },
      { targetBaseUrl: pattern },
    ];
  }

  const routes = await Route.find(filter).sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    count: routes.length,
    data: routes,
  });
}

async function getRouteById(req, res) {
  const { id } = req.validated.params;
  const route = await Route.findById(id);

  if (!route) {
    throw new AppError(404, "Route not found", "ROUTE_NOT_FOUND");
  }

  res.status(200).json({
    success: true,
    data: route,
  });
}

async function createRoute(req, res) {
  const payload = req.validated.body;
  const safeUrl = normalizeTargetUrl(
    await assertSafeTargetUrl(payload.targetBaseUrl)
  );
  const initialCapacity = payload.rateLimit?.capacity ?? 10;

  const route = await Route.create({
    ...payload,
    targetBaseUrl: safeUrl,
    runtimeState: {
      tokens: initialCapacity,
      lastRefillAt: new Date(),
    },
  });

  res.status(201).json({
    success: true,
    data: route,
  });
}

async function updateRoute(req, res) {
  const { id } = req.validated.params;
  const payload = req.validated.body;

  const existing = await Route.findById(id);
  if (!existing) {
    throw new AppError(404, "Route not found", "ROUTE_NOT_FOUND");
  }

  const setOps = {};
  const scalarFields = ["name", "slug", "isActive", "timeoutMs", "stripPrefix"];

  for (const field of scalarFields) {
    if (payload[field] !== undefined) {
      setOps[field] = payload[field];
    }
  }

  if (payload.targetBaseUrl !== undefined) {
    setOps.targetBaseUrl = normalizeTargetUrl(
      await assertSafeTargetUrl(payload.targetBaseUrl)
    );
  }

  if (payload.rateLimit) {
    for (const [key, value] of Object.entries(payload.rateLimit)) {
      if (value !== undefined) {
        setOps[`rateLimit.${key}`] = value;
      }
    }

    if (
      payload.rateLimit.capacity !== undefined &&
      payload.rateLimit.capacity < existing.runtimeState.tokens
    ) {
      setOps["runtimeState.tokens"] = payload.rateLimit.capacity;
    }
  }

  if (payload.circuitBreaker) {
    for (const [key, value] of Object.entries(payload.circuitBreaker)) {
      if (value !== undefined) {
        setOps[`circuitBreaker.${key}`] = value;
      }
    }
  }

  const updated = await Route.findByIdAndUpdate(
    id,
    { $set: setOps },
    { new: true, runValidators: true }
  );

  res.status(200).json({
    success: true,
    data: updated,
  });
}

async function resetRouteCircuit(req, res) {
  const { id } = req.validated.params;

  const existing = await Route.findById(id);
  if (!existing) {
    throw new AppError(404, "Route not found", "ROUTE_NOT_FOUND");
  }

  const updated = await Route.findByIdAndUpdate(
    id,
    {
      $set: {
        "runtimeState.cbState": "CLOSED",
        "runtimeState.consecutiveFailures": 0,
        "runtimeState.openedAt": null,
        "runtimeState.halfOpenInFlight": 0,
        "runtimeState.tokens": existing.rateLimit.capacity,
        "runtimeState.lastRefillAt": new Date(),
      },
    },
    { new: true, runValidators: true }
  );

  res.status(200).json({
    success: true,
    data: updated,
  });
}

async function deleteRoute(req, res) {
  const { id } = req.validated.params;
  const { purgeLogs } = req.validated?.query || {};

  const route = await Route.findByIdAndDelete(id);
  if (!route) {
    throw new AppError(404, "Route not found", "ROUTE_NOT_FOUND");
  }

  let deletedLogsCount = 0;
  if (purgeLogs !== "false") {
    const result = await RequestLog.deleteMany({ routeId: route._id });
    deletedLogsCount = result.deletedCount || 0;
  }

  res.status(200).json({
    success: true,
    data: {
      id: route._id,
      slug: route.slug,
      deletedLogsCount,
    },
  });
}

module.exports = {
  listRoutes,
  getRouteById,
  createRoute,
  updateRoute,
  resetRouteCircuit,
  deleteRoute,
};
