const crypto = require("crypto");
const http = require("http");
const https = require("https");
const env = require("../config/env");
const Route = require("../models/Route");
const AppError = require("../utils/AppError");
const {
  HOP_BY_HOP_HEADERS,
  redactHeaders,
  truncateBody,
} = require("../utils/sanitize");
const { assertSafeTargetUrl, createSafeLookup } = require("../utils/urlGuard");
const rateLimiter = require("./rateLimiter");
const circuitBreaker = require("./circuitBreaker");
const logBatcher = require("./logBatcher");

const MAX_REQ_BODY_BYTES = 262144;
const LOG_BODY_MAX_BYTES = 65536;

function buildTargetUrl(route, incomingUrl = "/") {
  const base = new URL(route.targetBaseUrl);
  const rawIncoming = String(incomingUrl || "/");
  const qIndex = rawIncoming.indexOf("?");
  const rawPath = qIndex === -1 ? rawIncoming : rawIncoming.slice(0, qIndex);
  const search = qIndex === -1 ? "" : rawIncoming.slice(qIndex);

  if (rawPath.includes("\\")) {
    throw new AppError(400, "Invalid proxy target path", "INVALID_PROXY_PATH");
  }

  const cleanSubpath = rawPath.replace(/^\/+/, "");
  const basePath = base.pathname.replace(/\/+$/, "");
  const joinedPath = cleanSubpath
    ? `${basePath}/${cleanSubpath}`
    : basePath || "/";

  const target = new URL(`${base.origin}${joinedPath}${search}`);

  if (target.origin !== base.origin) {
    throw new AppError(400, "Invalid proxy target path", "INVALID_PROXY_PATH");
  }

  return target;
}

function readRequestBody(req, maxBytes = MAX_REQ_BODY_BYTES) {
  if (
    req.method === "GET" ||
    req.method === "HEAD" ||
    req.headers["content-length"] === "0" ||
    req.readableEnded
  ) {
    return Promise.resolve(Buffer.alloc(0));
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on("data", (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        req.pause();
        reject(
          new AppError(
            413,
            "Request payload exceeds 256 KB gateway limit",
            "PAYLOAD_TOO_LARGE"
          )
        );
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function isBinaryContentType(contentType) {
  const ct = String(contentType || "").toLowerCase();
  return (
    ct.startsWith("image/") ||
    ct.startsWith("audio/") ||
    ct.startsWith("video/") ||
    ct.startsWith("font/") ||
    ct.includes("application/octet-stream") ||
    ct.includes("application/pdf")
  );
}

function extractReplayIncomingUrl(logPath, slug) {
  const raw = String(logPath || "/");
  const prefix = `/gateway/${slug}`;
  if (raw.startsWith(prefix)) {
    const remainder = raw.slice(prefix.length);
    if (!remainder || remainder.startsWith("?")) {
      return `/${remainder}`;
    }
    return remainder;
  }
  return raw;
}

function buildReplayHeaders(loggedHeaders = {}, requestId) {
  const safe = {};
  if (loggedHeaders && typeof loggedHeaders === "object") {
    for (const [key, value] of Object.entries(loggedHeaders)) {
      const lower = String(key).toLowerCase();
      if (
        value === undefined ||
        value === null ||
        value === "[REDACTED]" ||
        HOP_BY_HOP_HEADERS.has(lower) ||
        lower === "accept-encoding"
      ) {
        continue;
      }
      safe[lower] = String(value);
    }
  }
  safe["x-request-id"] = requestId;
  return safe;
}

async function executeGatewayPipeline({
  route,
  method,
  incomingUrl,
  logPath,
  incomingHeaders,
  rawBody,
  requestId,
  clientIp,
  hostHeader,
  protocol,
  replayedFromId = null,
  streamContext = null,
}) {
  const startTime = performance.now();

  const getLatencyMs = () =>
    Math.max(0, Math.round(performance.now() - startTime));

  const enqueueLog = ({
    targetUrl,
    decision,
    statusCode,
    latencyMs,
    resHeaders = {},
    resBodyBuf = null,
    resBodyTruncated = false,
    resSizeBytes = 0,
    isBinaryRes = false,
    errorMessage = null,
  }) => {
    const reqTrunc =
      rawBody && rawBody.length > 0
        ? truncateBody(rawBody, LOG_BODY_MAX_BYTES)
        : { text: null, truncated: false, byteLength: 0 };

    let resText = null;
    let resTruncated = Boolean(resBodyTruncated);
    if (isBinaryRes) {
      resText = "[binary content omitted]";
    } else if (resBodyBuf && resBodyBuf.length > 0) {
      const resTrunc = truncateBody(resBodyBuf, LOG_BODY_MAX_BYTES);
      resText = resTrunc.text;
      resTruncated = resTruncated || resTrunc.truncated;
    }

    logBatcher.enqueue({
      requestId,
      routeId: route._id,
      routeSlug: route.slug,
      method,
      path: logPath,
      targetUrl,
      decision,
      statusCode,
      latencyMs,
      replayedFromId,
      requestHeaders: redactHeaders(incomingHeaders),
      responseHeaders: redactHeaders(resHeaders),
      requestBody: reqTrunc.text,
      responseBody: resText,
      bodyTruncated: Boolean(reqTrunc.truncated || resTruncated),
      responseSizeBytes: resSizeBytes,
      errorMessage,
    });
  };

  if (!route.isActive) {
    const latencyMs = getLatencyMs();
    const cbState = route.runtimeState?.cbState || "CLOSED";
    enqueueLog({
      targetUrl: route.targetBaseUrl,
      decision: "ROUTE_DISABLED",
      statusCode: 503,
      latencyMs,
      errorMessage: "Route is disabled",
    });
    return {
      requestId,
      replayedFromId,
      decision: "ROUTE_DISABLED",
      cbState,
      statusCode: 503,
      latencyMs,
      retryAfterSec: 0,
      rateLimit: null,
      headers: {},
      body: {
        success: false,
        code: "ROUTE_DISABLED",
        message: "Route is currently disabled",
        requestId,
      },
      bodyTruncated: false,
      streamed: false,
    };
  }

  let targetUrl;
  try {
    targetUrl = buildTargetUrl(route, incomingUrl);
    await assertSafeTargetUrl(targetUrl.toString());
  } catch (err) {
    if (err.code === "SSRF_BLOCKED") {
      const latencyMs = getLatencyMs();
      const cbState = route.runtimeState?.cbState || "CLOSED";
      enqueueLog({
        targetUrl: targetUrl ? targetUrl.toString() : route.targetBaseUrl,
        decision: "SSRF_BLOCKED",
        statusCode: 403,
        latencyMs,
        errorMessage: err.message,
      });
      return {
        requestId,
        replayedFromId,
        decision: "SSRF_BLOCKED",
        cbState,
        statusCode: 403,
        latencyMs,
        retryAfterSec: 0,
        rateLimit: null,
        headers: {},
        body: {
          success: false,
          code: "SSRF_BLOCKED",
          message: err.message,
          requestId,
        },
        bodyTruncated: false,
        streamed: false,
      };
    }
    throw err;
  }

  const cbPermit = await circuitBreaker.acquirePermit(route);
  if (cbPermit.routeMissing) {
    throw new AppError(
      404,
      `Gateway route not found: ${route.slug}`,
      "ROUTE_NOT_FOUND"
    );
  }

  if (!cbPermit.allowed) {
    const latencyMs = getLatencyMs();
    enqueueLog({
      targetUrl: targetUrl.toString(),
      decision: "CIRCUIT_OPEN",
      statusCode: 503,
      latencyMs,
      errorMessage: "Circuit breaker is open",
    });
    return {
      requestId,
      replayedFromId,
      decision: "CIRCUIT_OPEN",
      cbState: cbPermit.state,
      statusCode: 503,
      latencyMs,
      retryAfterSec: cbPermit.retryAfterSec,
      rateLimit: null,
      headers: {},
      body: {
        success: false,
        code: "CIRCUIT_OPEN",
        message: "Circuit breaker is open for this route",
        retryAfterSec: cbPermit.retryAfterSec,
        requestId,
      },
      bodyTruncated: false,
      streamed: false,
    };
  }

  const rateResult = await rateLimiter.consumeToken(route);
  if (rateResult.routeMissing) {
    if (cbPermit.isProbe) {
      await circuitBreaker.releaseProbe(route._id);
    }
    throw new AppError(
      404,
      `Gateway route not found: ${route.slug}`,
      "ROUTE_NOT_FOUND"
    );
  }

  if (!rateResult.allowed) {
    if (cbPermit.isProbe) {
      await circuitBreaker.releaseProbe(route._id);
    }
    const latencyMs = getLatencyMs();
    enqueueLog({
      targetUrl: targetUrl.toString(),
      decision: "RATE_LIMITED",
      statusCode: 429,
      latencyMs,
      errorMessage: "Rate limit exceeded",
    });
    return {
      requestId,
      replayedFromId,
      decision: "RATE_LIMITED",
      cbState: cbPermit.state,
      statusCode: 429,
      latencyMs,
      retryAfterSec: rateResult.retryAfterSec,
      rateLimit: rateResult,
      headers: {},
      body: {
        success: false,
        code: "RATE_LIMITED",
        message: "Rate limit exceeded",
        retryAfterSec: rateResult.retryAfterSec,
        requestId,
      },
      bodyTruncated: false,
      streamed: false,
    };
  }

  let bodyBuffer = rawBody;
  if (typeof bodyBuffer === "function") {
    try {
      bodyBuffer = await bodyBuffer();
    } catch (err) {
      if (cbPermit.isProbe) {
        await circuitBreaker.releaseProbe(route._id);
      }
      throw err;
    }
  }
  rawBody = bodyBuffer || Buffer.alloc(0);

  const outboundHeaders = {};
  for (const [key, value] of Object.entries(incomingHeaders || {})) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower) || lower === "accept-encoding") {
      continue;
    }
    if (value !== undefined) {
      outboundHeaders[key] = value;
    }
  }

  outboundHeaders.host = targetUrl.host;
  if (rawBody.length > 0) {
    outboundHeaders["content-length"] = String(rawBody.length);
  }
  outboundHeaders["x-request-id"] = requestId;

  if (clientIp) {
    outboundHeaders["x-forwarded-for"] = outboundHeaders["x-forwarded-for"]
      ? `${outboundHeaders["x-forwarded-for"]}, ${clientIp}`
      : clientIp;
  }
  if (hostHeader) {
    outboundHeaders["x-forwarded-host"] = hostHeader;
  }
  outboundHeaders["x-forwarded-proto"] = protocol || "http";

  const transport = targetUrl.protocol === "https:" ? https : http;
  const controller = new AbortController();
  let timedOut = false;
  let clientAborted = false;
  let responded = false;

  const timeoutTimer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("UPSTREAM_TIMEOUT"));
  }, route.timeoutMs);

  if (streamContext?.res) {
    streamContext.res.on("close", () => {
      if (!streamContext.res.writableEnded && !responded) {
        clientAborted = true;
        clearTimeout(timeoutTimer);
        controller.abort(new Error("CLIENT_ABORTED"));
        if (cbPermit.isProbe) {
          circuitBreaker.releaseProbe(route._id).catch(() => {});
        }
      }
    });
  }

  return new Promise((resolve) => {
    const outboundReq = transport.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname.replace(/^\[|\]$/g, ""),
        port: targetUrl.port || undefined,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: outboundHeaders,
        lookup: createSafeLookup(env.ALLOW_LOCAL_UPSTREAMS),
        agent: false,
        signal: controller.signal,
      },
      async (upstreamRes) => {
        clearTimeout(timeoutTimer);

        if (responded || clientAborted) {
          upstreamRes.resume();
          return resolve(null);
        }

        responded = true;
        const latencyMs = getLatencyMs();
        const statusCode = upstreamRes.statusCode || 502;

        const safeResHeaders = {};
        for (const [key, value] of Object.entries(upstreamRes.headers)) {
          if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase()) && value !== undefined) {
            safeResHeaders[key] = value;
          }
        }

        let decision;
        let finalCbState;
        try {
          if (statusCode >= 500) {
            decision = "UPSTREAM_ERROR";
            finalCbState = await circuitBreaker.recordFailure(route._id, {
              isProbe: cbPermit.isProbe,
            });
          } else {
            decision = "FORWARDED";
            finalCbState = await circuitBreaker.recordSuccess(route._id, {
              isProbe: cbPermit.isProbe,
            });
          }
        } catch {
          decision = statusCode >= 500 ? "UPSTREAM_ERROR" : "FORWARDED";
          finalCbState = cbPermit.state;
        }

        if (streamContext) {
          streamContext.setGatewayHeaders({
            decision,
            cbState: finalCbState,
            latencyMs,
            rateLimit: rateResult,
          });
          streamContext.res.writeHead(statusCode, safeResHeaders);
        }

        const binaryRes = isBinaryContentType(upstreamRes.headers["content-type"]);
        const captureChunks = [];
        let capturedBytes = 0;
        let totalResBytes = 0;
        let bodyTruncated = false;

        upstreamRes.on("data", (chunk) => {
          totalResBytes += chunk.length;
          if (streamContext) {
            streamContext.res.write(chunk);
          }

          if (!binaryRes && capturedBytes < LOG_BODY_MAX_BYTES) {
            const remaining = LOG_BODY_MAX_BYTES - capturedBytes;
            if (chunk.length <= remaining) {
              captureChunks.push(chunk);
              capturedBytes += chunk.length;
            } else {
              captureChunks.push(chunk.subarray(0, remaining));
              capturedBytes += remaining;
              bodyTruncated = true;
            }
          } else if (!binaryRes) {
            bodyTruncated = true;
          }
        });

        upstreamRes.on("end", () => {
          if (streamContext && !streamContext.res.writableEnded) {
            streamContext.res.end();
          }

          const resBodyBuf = binaryRes ? null : Buffer.concat(captureChunks);

          enqueueLog({
            targetUrl: targetUrl.toString(),
            decision,
            statusCode,
            latencyMs,
            resHeaders: safeResHeaders,
            resBodyBuf,
            resBodyTruncated: bodyTruncated,
            resSizeBytes: totalResBytes,
            isBinaryRes: binaryRes,
            errorMessage:
              statusCode >= 500 ? `Upstream returned HTTP ${statusCode}` : null,
          });

          resolve({
            requestId,
            replayedFromId,
            decision,
            cbState: finalCbState,
            statusCode,
            latencyMs,
            retryAfterSec: 0,
            rateLimit: rateResult,
            headers: redactHeaders(safeResHeaders),
            body: binaryRes
              ? "[binary content omitted]"
              : resBodyBuf
                ? resBodyBuf.toString("utf8")
                : null,
            bodyTruncated,
            streamed: Boolean(streamContext),
          });
        });

        upstreamRes.on("error", () => {
          if (streamContext && !streamContext.res.writableEnded) {
            streamContext.res.end();
          }
          resolve(null);
        });
      }
    );

    outboundReq.on("error", async (err) => {
      clearTimeout(timeoutTimer);

      if (responded || clientAborted) {
        return resolve(null);
      }

      responded = true;
      const latencyMs = getLatencyMs();

      const isSsrf =
        err.code === "SSRF_BLOCKED" || err.cause?.code === "SSRF_BLOCKED";

      if (isSsrf) {
        if (cbPermit.isProbe) {
          await circuitBreaker.releaseProbe(route._id).catch(() => {});
        }
        enqueueLog({
          targetUrl: targetUrl.toString(),
          decision: "SSRF_BLOCKED",
          statusCode: 403,
          latencyMs,
          errorMessage: err.message,
        });
        return resolve({
          requestId,
          replayedFromId,
          decision: "SSRF_BLOCKED",
          cbState: cbPermit.state,
          statusCode: 403,
          latencyMs,
          retryAfterSec: 0,
          rateLimit: rateResult,
          headers: {},
          body: {
            success: false,
            code: "SSRF_BLOCKED",
            message: err.message,
            requestId,
          },
          bodyTruncated: false,
          streamed: false,
        });
      }

      let finalCbState = cbPermit.state;
      try {
        finalCbState = await circuitBreaker.recordFailure(route._id, {
          isProbe: cbPermit.isProbe,
        });
      } catch {
        finalCbState = cbPermit.state;
      }

      if (timedOut) {
        enqueueLog({
          targetUrl: targetUrl.toString(),
          decision: "TIMEOUT",
          statusCode: 504,
          latencyMs,
          errorMessage: `Upstream timed out after ${route.timeoutMs}ms`,
        });
        return resolve({
          requestId,
          replayedFromId,
          decision: "TIMEOUT",
          cbState: finalCbState,
          statusCode: 504,
          latencyMs,
          retryAfterSec: 0,
          rateLimit: rateResult,
          headers: {},
          body: {
            success: false,
            code: "TIMEOUT",
            message: `Upstream timed out after ${route.timeoutMs}ms`,
            requestId,
          },
          bodyTruncated: false,
          streamed: false,
        });
      }

      enqueueLog({
        targetUrl: targetUrl.toString(),
        decision: "UPSTREAM_ERROR",
        statusCode: 502,
        latencyMs,
        errorMessage: err.message || "Upstream connection failed",
      });
      return resolve({
        requestId,
        replayedFromId,
        decision: "UPSTREAM_ERROR",
        cbState: finalCbState,
        statusCode: 502,
        latencyMs,
        retryAfterSec: 0,
        rateLimit: rateResult,
        headers: {},
        body: {
          success: false,
          code: "UPSTREAM_ERROR",
          message: err.message || "Upstream request failed",
          requestId,
        },
        bodyTruncated: false,
        streamed: false,
      });
    });

    if (rawBody.length > 0) {
      outboundReq.write(rawBody);
    }
    outboundReq.end();
  });
}

async function proxyRequestHandler(req, res, next) {
  const requestId = req.headers["x-request-id"];
  const slug = String(req.params.slug || "").trim().toLowerCase();

  const setGatewayHeaders = ({
    decision,
    cbState,
    latencyMs,
    rateLimit,
    retryAfterSec,
  }) => {
    res.setHeader("X-PulseGate-Decision", decision);
    res.setHeader("X-PulseGate-Circuit", cbState || "UNKNOWN");
    res.setHeader("X-PulseGate-Latency-Ms", String(latencyMs));
    res.setHeader("X-Request-ID", requestId);

    if (rateLimit && !rateLimit.bypassed && rateLimit.limit !== null) {
      res.setHeader("X-RateLimit-Limit", String(rateLimit.limit));
      res.setHeader(
        "X-RateLimit-Remaining",
        String(Math.max(0, rateLimit.remaining ?? 0))
      );
    }

    if (retryAfterSec !== undefined && retryAfterSec > 0) {
      res.setHeader("Retry-After", String(retryAfterSec));
    }
  };

  let route;
  try {
    route = await Route.findOne({ slug }).lean();
  } catch (err) {
    return next(err);
  }

  if (!route) {
    return next(
      new AppError(404, `Gateway route not found: ${slug}`, "ROUTE_NOT_FOUND")
    );
  }

  try {
    const result = await executeGatewayPipeline({
      route,
      method: req.method,
      incomingUrl: req.url,
      logPath: req.originalUrl,
      incomingHeaders: req.headers,
      rawBody: () => readRequestBody(req, MAX_REQ_BODY_BYTES),
      requestId,
      clientIp: req.ip || req.socket?.remoteAddress,
      hostHeader: req.headers.host,
      protocol: req.protocol || "http",
      replayedFromId: null,
      streamContext: { res, setGatewayHeaders },
    });

    if (result && !result.streamed && !res.headersSent) {
      setGatewayHeaders({
        decision: result.decision,
        cbState: result.cbState,
        latencyMs: result.latencyMs,
        rateLimit: result.rateLimit,
        retryAfterSec: result.retryAfterSec,
      });
      return res.status(result.statusCode).json(result.body);
    }
  } catch (err) {
    return next(err);
  }
}

async function replayRequest(logDoc, route) {
  if (logDoc.bodyTruncated && logDoc.requestBody) {
    throw new AppError(
      409,
      "Cannot replay a request whose body was truncated",
      "REPLAY_BODY_TRUNCATED"
    );
  }

  const requestId = crypto.randomUUID();
  const incomingUrl = extractReplayIncomingUrl(logDoc.path, route.slug);
  const replayHeaders = buildReplayHeaders(logDoc.requestHeaders, requestId);
  const rawBody = logDoc.requestBody
    ? Buffer.from(logDoc.requestBody, "utf8")
    : Buffer.alloc(0);

  const result = await executeGatewayPipeline({
    route,
    method: logDoc.method,
    incomingUrl,
    logPath: `/gateway/${route.slug}${incomingUrl === "/" ? "" : incomingUrl}`,
    incomingHeaders: replayHeaders,
    rawBody,
    requestId,
    clientIp: null,
    hostHeader: null,
    protocol: "http",
    replayedFromId: logDoc._id,
    streamContext: null,
  });

  let parsedBody = result.body;
  if (typeof result.body === "string") {
    try {
      parsedBody = JSON.parse(result.body);
    } catch {
      parsedBody = result.body;
    }
  }

  return {
    requestId: result.requestId,
    replayedFromId: logDoc._id,
    decision: result.decision,
    cbState: result.cbState,
    statusCode: result.statusCode,
    latencyMs: result.latencyMs,
    retryAfterSec: result.retryAfterSec,
    headers: result.headers,
    body: parsedBody,
    bodyTruncated: result.bodyTruncated,
  };
}

module.exports = {
  MAX_REQ_BODY_BYTES,
  LOG_BODY_MAX_BYTES,
  buildTargetUrl,
  readRequestBody,
  proxyRequestHandler,
  replayRequest,
};
