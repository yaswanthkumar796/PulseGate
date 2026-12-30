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
  const params = new URLSearchParams();
  if (window) params.set("window", window);
  if (routeSlug) params.set("routeSlug", routeSlug);
  if (bucketMinutes) params.set("bucketMinutes", String(bucketMinutes));
  return request(`/api/metrics/overview?${params.toString()}`, options);
}

export function getRoutes(options = {}) {
  return request("/api/routes", options);
}
