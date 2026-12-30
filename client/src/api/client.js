const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

export class ApiError extends Error {
  constructor({ status, code, message, errors = null, requestId = null }) {
    super(message || "API request failed");
    this.name = "ApiError";
    this.status = status;
    this.code = code || "API_ERROR";
    this.errors = errors;
    this.requestId = requestId;
  }
}

function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

async function request(path, { method = "GET", body, timeoutMs = 10000, signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    const headers = {};
    let serializedBody;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(body);
    }

    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: serializedBody,
      signal: controller.signal,
    });

    const requestId = res.headers.get("x-request-id") || null;
    let payload = null;
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      payload = await res.json();
    }

    if (!res.ok) {
      throw new ApiError({
        status: res.status,
        code: payload?.code || "HTTP_ERROR",
        message: payload?.message || `Request failed with status ${res.status}`,
        errors: payload?.errors || null,
        requestId: payload?.requestId || requestId,
      });
    }

    return payload;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err.name === "AbortError") {
      throw new ApiError({
        status: 0,
        code: "REQUEST_ABORTED",
        message: "Request timed out or was cancelled",
      });
    }
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: err.message || "Unable to reach PulseGate server",
    });
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export function getHealth(options = {}) {
  return request("/api/health", options);
}

export function getOverviewMetrics({ window = "1h", routeSlug = "", bucketMinutes } = {}, options = {}) {
  return request(
    `/api/metrics/overview${buildQuery({ window, routeSlug, bucketMinutes })}`,
    options
  );
}

export function getRoutes(params = {}, options = {}) {
  return request(`/api/routes${buildQuery(params)}`, options);
}

export function createRoute(payload, options = {}) {
  return request("/api/routes", { ...options, method: "POST", body: payload });
}

export function updateRoute(id, payload, options = {}) {
  return request(`/api/routes/${encodeURIComponent(id)}`, {
    ...options,
    method: "PATCH",
    body: payload,
  });
}

export function deleteRoute(id, options = {}) {
  return request(`/api/routes/${encodeURIComponent(id)}`, {
    ...options,
    method: "DELETE",
  });
}

export function resetRouteCircuit(id, options = {}) {
  return request(`/api/routes/${encodeURIComponent(id)}/reset-circuit`, {
    ...options,
    method: "POST",
  });
}

export function getLogs(params = {}, options = {}) {
  return request(`/api/logs${buildQuery(params)}`, options);
}

export function getLogById(id, options = {}) {
  return request(`/api/logs/${encodeURIComponent(id)}`, options);
}

export function replayLog(id, options = {}) {
  return request(`/api/logs/${encodeURIComponent(id)}/replay`, {
    ...options,
    method: "POST",
    timeoutMs: 20000,
  });
}

export function clearLogs(routeSlug, options = {}) {
  const qs = routeSlug ? buildQuery({ routeSlug }) : "";
  return request(`/api/logs${qs}`, { ...options, method: "DELETE" });
}

export async function sendGatewayRequest({
  slug,
  subpath = "",
  method = "GET",
  headers = {},
  body,
  timeoutMs = 15000,
  signal,
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const normalizedSubpath = subpath
    ? subpath.startsWith("/") || subpath.startsWith("?")
      ? subpath
      : `/${subpath}`
    : "";

  const url = `${API_BASE}/gateway/${encodeURIComponent(slug)}${normalizedSubpath}`;
  const start = performance.now();

  try {
    const reqHeaders = { ...headers };
    let serializedBody;
    if (body !== undefined && body !== null && body !== "" && !["GET", "HEAD"].includes(method)) {
      if (!reqHeaders["Content-Type"] && !reqHeaders["content-type"]) {
        reqHeaders["Content-Type"] = "application/json";
      }
      serializedBody = typeof body === "string" ? body : JSON.stringify(body);
    }

    const res = await fetch(url, {
      method,
      headers: reqHeaders,
      body: serializedBody,
      signal: controller.signal,
    });

    const latencyMs = Math.max(0, Math.round(performance.now() - start));
    const bodyText = await res.text();
    let bodyJson = null;
    try {
      bodyJson = JSON.parse(bodyText);
    } catch {
      bodyJson = null;
    }

    const gatewayLatencyRaw = res.headers.get("x-pulsegate-latency-ms");
    const rateLimitLimitRaw = res.headers.get("x-ratelimit-limit");
    const rateLimitRemRaw = res.headers.get("x-ratelimit-remaining");
    const retryAfterRaw = res.headers.get("retry-after");

    return {
      ok: res.ok,
      status: res.status,
      decision: res.headers.get("x-pulsegate-decision") || (res.ok ? "FORWARDED" : "UPSTREAM_ERROR"),
      circuit: res.headers.get("x-pulsegate-circuit") || "UNKNOWN",
      latencyMs,
      gatewayLatencyMs: gatewayLatencyRaw !== null ? Number(gatewayLatencyRaw) : null,
      rateLimitLimit: rateLimitLimitRaw !== null ? Number(rateLimitLimitRaw) : null,
      rateLimitRemaining: rateLimitRemRaw !== null ? Number(rateLimitRemRaw) : null,
      retryAfter: retryAfterRaw !== null ? Number(retryAfterRaw) : null,
      requestId: res.headers.get("x-request-id") || null,
      bodyText,
      bodyJson,
      aborted: false,
      networkError: null,
    };
  } catch (err) {
    const latencyMs = Math.max(0, Math.round(performance.now() - start));
    const isAbort = err.name === "AbortError";
    return {
      ok: false,
      status: 0,
      decision: isAbort ? "ABORTED" : "NETWORK_ERROR",
      circuit: "UNKNOWN",
      latencyMs,
      gatewayLatencyMs: null,
      rateLimitLimit: null,
      rateLimitRemaining: null,
      retryAfter: null,
      requestId: null,
      bodyText: err.message || "",
      bodyJson: null,
      aborted: isAbort,
      networkError: isAbort ? null : err.message || "Network error",
    };
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", onExternalAbort);
    }
  }
}
