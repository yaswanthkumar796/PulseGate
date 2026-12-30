const Route = require("../models/Route");
const RequestLog = require("../models/RequestLog");
const AppError = require("../utils/AppError");
const { replayRequest } = require("../services/proxyService");

function escapeRegex(input) {
  return String(input).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STATUS_GROUP_RANGES = {
  "2xx": { $gte: 200, $lte: 299 },
  "3xx": { $gte: 300, $lte: 399 },
  "4xx": { $gte: 400, $lte: 499 },
  "5xx": { $gte: 500, $lte: 599 },
};

async function listLogs(req, res) {
  const {
    routeSlug,
    decision,
    method,
    statusGroup,
    replayedOnly,
    search,
    from,
    to,
    page,
    limit,
  } = req.validated.query;

  const filter = {};

  if (routeSlug) {
    filter.routeSlug = routeSlug;
  }

  if (decision) {
    filter.decision = decision;
  }

  if (method) {
    filter.method = method;
  }

  if (statusGroup && STATUS_GROUP_RANGES[statusGroup]) {
    filter.statusCode = STATUS_GROUP_RANGES[statusGroup];
  }

  if (replayedOnly === "true") {
    filter.replayedFromId = { $ne: null };
  } else if (replayedOnly === "false") {
    filter.replayedFromId = null;
  }

  if (from || to) {
    filter.createdAt = {};
    if (from) {
      filter.createdAt.$gte = new Date(from);
    }
    if (to) {
      filter.createdAt.$lte = new Date(to);
    }
  }

  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ path: pattern }, { requestId: pattern }];
  }

  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    RequestLog.find(filter)
      .select("-requestHeaders -responseHeaders -requestBody -responseBody")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    RequestLog.countDocuments(filter),
  ]);

  const pages = total === 0 ? 0 : Math.ceil(total / limit);

  res.status(200).json({
    success: true,
    data: items,
    pagination: {
      total,
      page,
      pages,
      limit,
    },
  });
}

async function getLogById(req, res) {
  const { id } = req.validated.params;
  const log = await RequestLog.findById(id).lean();

  if (!log) {
    throw new AppError(404, "Request log not found", "LOG_NOT_FOUND");
  }

  res.status(200).json({
    success: true,
    data: log,
  });
}

async function replayLogById(req, res) {
  const { id } = req.validated.params;
  const log = await RequestLog.findById(id).lean();

  if (!log) {
    throw new AppError(404, "Request log not found", "LOG_NOT_FOUND");
  }

  let route = await Route.findById(log.routeId).lean();
  if (!route) {
    route = await Route.findOne({ slug: log.routeSlug }).lean();
  }

  if (!route) {
    throw new AppError(
      404,
      `Route for log (${log.routeSlug}) no longer exists`,
      "ROUTE_NOT_FOUND"
    );
  }

  const result = await replayRequest(log, route);

  res.status(200).json({
    success: true,
    data: result,
  });
}

async function clearLogs(req, res) {
  const { routeSlug } = req.validated.query;
  const filter = {};

  if (routeSlug) {
    filter.routeSlug = routeSlug;
  }

  const result = await RequestLog.deleteMany(filter);

  res.status(200).json({
    success: true,
    data: {
      deletedCount: result.deletedCount || 0,
    },
  });
}

module.exports = {
  listLogs,
  getLogById,
  replayLogById,
  clearLogs,
};
