const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-access-token",
  "api-key",
]);

function redactHeaders(headers = {}) {
  if (!headers || typeof headers !== "object") {
    return {};
  }

  const redacted = {};

  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined || value === null) {
      continue;
    }

    const lowerKey = String(key).toLowerCase();

    if (SENSITIVE_HEADERS.has(lowerKey)) {
      redacted[lowerKey] = "[REDACTED]";
      continue;
    }

    if (Array.isArray(value)) {
      const cleaned = value
        .filter((item) => item !== undefined && item !== null)
        .map((item) => String(item));
      if (cleaned.length > 0) {
        redacted[lowerKey] = cleaned.join(", ");
      }
      continue;
    }

    redacted[lowerKey] = String(value);
  }

  return redacted;
}

function truncateBody(body, maxBytes = 65536) {
  if (body === null || body === undefined) {
    return {
      text: null,
      truncated: false,
      byteLength: 0,
    };
  }

  let buffer;
  if (Buffer.isBuffer(body)) {
    buffer = body;
  } else if (typeof body === "string") {
    buffer = Buffer.from(body, "utf8");
  } else {
    let serialized;
    try {
      serialized = JSON.stringify(body);
    } catch {
      serialized = String(body);
    }
    buffer = Buffer.from(serialized ?? "", "utf8");
  }

  const byteLength = buffer.length;
  if (byteLength <= maxBytes) {
    return {
      text: buffer.toString("utf8"),
      truncated: false,
      byteLength,
    };
  }

  return {
    text: buffer.subarray(0, maxBytes).toString("utf8"),
    truncated: true,
    byteLength,
  };
}

module.exports = {
  HOP_BY_HOP_HEADERS,
  redactHeaders,
  truncateBody,
};
