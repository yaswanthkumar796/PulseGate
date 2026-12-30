const dns = require("dns");
const net = require("net");
const env = require("../config/env");
const AppError = require("./AppError");

const METADATA_HOSTNAMES = new Set(["metadata.google.internal"]);

function stripBrackets(hostname) {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function normalizeIp(rawIp) {
  let ip = String(rawIp).trim().toLowerCase();
  const zoneIndex = ip.indexOf("%");
  if (zoneIndex !== -1) {
    ip = ip.slice(0, zoneIndex);
  }

  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      return mapped;
    }
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const high = parseInt(hexParts[0], 16);
      const low = parseInt(hexParts[1], 16);
      if (!Number.isNaN(high) && !Number.isNaN(low)) {
        return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
      }
    }
  }

  return ip;
}

function ipv4ToInt(ip) {
  const parts = ip.split(".").map((part) => Number(part));
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

function inIpv4Cidr(ipInt, baseIp, prefixLen) {
  const baseInt = ipv4ToInt(baseIp);
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function parseFirstIpv6Hextet(ip) {
  if (ip.startsWith("::")) {
    return 0;
  }
  const firstPart = ip.split(":")[0];
  return parseInt(firstPart || "0", 16);
}

function isBlockedIpv4(ip, allowLocalUpstreams) {
  const ipInt = ipv4ToInt(ip);

  if (inIpv4Cidr(ipInt, "169.254.0.0", 16)) {
    return true;
  }

  if (
    inIpv4Cidr(ipInt, "10.0.0.0", 8) ||
    inIpv4Cidr(ipInt, "172.16.0.0", 12) ||
    inIpv4Cidr(ipInt, "192.168.0.0", 16) ||
    inIpv4Cidr(ipInt, "100.64.0.0", 10)
  ) {
    return true;
  }

  if (!allowLocalUpstreams) {
    if (
      inIpv4Cidr(ipInt, "127.0.0.0", 8) ||
      inIpv4Cidr(ipInt, "0.0.0.0", 8)
    ) {
      return true;
    }
  }

  return false;
}

function isBlockedIpv6(ip, allowLocalUpstreams) {
  const firstHextet = parseFirstIpv6Hextet(ip);

  if ((firstHextet & 0xffc0) === 0xfe80) {
    return true;
  }

  if ((firstHextet & 0xfe00) === 0xfc00) {
    return true;
  }

  if (!allowLocalUpstreams) {
    if (ip === "::1" || ip === "::") {
      return true;
    }
  }

  return false;
}

function isBlockedIp(rawIp, allowLocalUpstreams) {
  const ip = normalizeIp(rawIp);

  if (net.isIPv4(ip)) {
    return isBlockedIpv4(ip, allowLocalUpstreams);
  }

  if (net.isIPv6(ip)) {
    return isBlockedIpv6(ip, allowLocalUpstreams);
  }

  return true;
}

async function assertSafeTargetUrl(rawUrl, options = {}) {
  const allowLocalUpstreams =
    options.allowLocalUpstreams !== undefined
      ? Boolean(options.allowLocalUpstreams)
      : env.ALLOW_LOCAL_UPSTREAMS;

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(400, "Invalid target URL", "INVALID_URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(
      400,
      "Only http and https protocols are allowed",
      "INVALID_URL"
    );
  }

  if (parsed.username || parsed.password) {
    throw new AppError(
      400,
      "Target URL must not contain embedded credentials",
      "INVALID_URL"
    );
  }

  const cleanHostname = stripBrackets(parsed.hostname.toLowerCase());

  if (
    METADATA_HOSTNAMES.has(cleanHostname) ||
    cleanHostname.endsWith(".metadata.google.internal")
  ) {
    throw new AppError(
      403,
      "Access to cloud metadata endpoints is blocked",
      "SSRF_BLOCKED"
    );
  }

  if (
    !allowLocalUpstreams &&
    (cleanHostname === "localhost" || cleanHostname.endsWith(".localhost"))
  ) {
    throw new AppError(
      403,
      "Localhost upstreams are blocked",
      "SSRF_BLOCKED"
    );
  }

  if (net.isIP(cleanHostname) !== 0) {
    if (isBlockedIp(cleanHostname, allowLocalUpstreams)) {
      throw new AppError(
        403,
        "Target IP address is blocked by SSRF protection",
        "SSRF_BLOCKED"
      );
    }
  } else {
    let records;
    try {
      records = await dns.promises.lookup(cleanHostname, { all: true });
    } catch (error) {
      if (error.code === "ENOTFOUND" || error.code === "EAI_AGAIN") {
        throw new AppError(
          400,
          `Unable to resolve host: ${cleanHostname}`,
          "UNRESOLVABLE_HOST"
        );
      }
      throw new AppError(
        400,
        `DNS lookup failed for host: ${cleanHostname}`,
        "UNRESOLVABLE_HOST"
      );
    }

    if (!records || records.length === 0) {
      throw new AppError(
        400,
        `Unable to resolve host: ${cleanHostname}`,
        "UNRESOLVABLE_HOST"
      );
    }

    for (const record of records) {
      if (isBlockedIp(record.address, allowLocalUpstreams)) {
        throw new AppError(
          403,
          "Target URL resolves to a blocked IP address",
          "SSRF_BLOCKED"
        );
      }
    }
  }

  if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
    return parsed.origin;
  }

  return parsed.toString();
}

module.exports = {
  assertSafeTargetUrl,
};
