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

function stripZone(ip) {
  const zoneIndex = ip.indexOf("%");
  return zoneIndex === -1 ? ip : ip.slice(0, zoneIndex);
}

function ipv4ToInt(ip) {
  const parts = ip.split(".").map((part) => Number(part));
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

function ipv6ToBigInt(rawIp) {
  let ip = stripZone(stripBrackets(String(rawIp).trim().toLowerCase()));

  if (ip.includes(".")) {
    const lastColon = ip.lastIndexOf(":");
    const prefix = ip.slice(0, lastColon);
    const v4Part = ip.slice(lastColon + 1);
    const v4Int = ipv4ToInt(v4Part);
    const high = ((v4Int >>> 16) & 0xffff).toString(16);
    const low = (v4Int & 0xffff).toString(16);
    ip = `${prefix}:${high}:${low}`;
  }

  let groups;
  if (ip.includes("::")) {
    const [leftRaw, rightRaw] = ip.split("::");
    const left = leftRaw ? leftRaw.split(":") : [];
    const right = rightRaw ? rightRaw.split(":") : [];
    const missingCount = 8 - (left.length + right.length);
    const middle = Array(missingCount).fill("0");
    groups = [...left, ...middle, ...right];
  } else {
    groups = ip.split(":");
  }

  let value = 0n;
  for (const group of groups) {
    value = (value << 16n) | BigInt(Number.parseInt(group || "0", 16));
  }
  return value;
}

function inIpv4Cidr(ipInt, baseIp, prefixLen) {
  const baseInt = ipv4ToInt(baseIp);
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

function inIpv6Cidr(ipBigInt, baseIp, prefixLen) {
  const baseBigInt = ipv6ToBigInt(baseIp);
  const fullMask = (1n << 128n) - 1n;
  const mask =
    prefixLen === 0
      ? 0n
      : ((~0n << BigInt(128 - prefixLen)) & fullMask);
  return (ipBigInt & mask) === (baseBigInt & mask);
}

const ALWAYS_BLOCKED_IPV4_CIDRS = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
  ["255.255.255.255", 32],
];

const ALWAYS_BLOCKED_IPV6_CIDRS = [
  ["::", 128],
  ["100::", 64],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
];

function isBlockedIpv4Int(ipInt, allowLocalUpstreams) {
  for (const [baseIp, prefixLen] of ALWAYS_BLOCKED_IPV4_CIDRS) {
    if (inIpv4Cidr(ipInt, baseIp, prefixLen)) {
      return true;
    }
  }

  if (!allowLocalUpstreams && inIpv4Cidr(ipInt, "127.0.0.0", 8)) {
    return true;
  }

  return false;
}

function isBlockedIpv6BigInt(ipBigInt, allowLocalUpstreams) {
  if ((ipBigInt >> 32n) === 0xffffn) {
    const embeddedIpv4Int = Number(ipBigInt & 0xffffffffn) >>> 0;
    return isBlockedIpv4Int(embeddedIpv4Int, allowLocalUpstreams);
  }

  for (const [baseIp, prefixLen] of ALWAYS_BLOCKED_IPV6_CIDRS) {
    if (inIpv6Cidr(ipBigInt, baseIp, prefixLen)) {
      return true;
    }
  }

  if (!allowLocalUpstreams && inIpv6Cidr(ipBigInt, "::1", 128)) {
    return true;
  }

  return false;
}

function isBlockedIp(rawIp, allowLocalUpstreams) {
  const cleanIp = stripZone(stripBrackets(String(rawIp).trim().toLowerCase()));

  if (net.isIPv4(cleanIp)) {
    return isBlockedIpv4Int(ipv4ToInt(cleanIp), allowLocalUpstreams);
  }

  if (net.isIPv6(cleanIp)) {
    return isBlockedIpv6BigInt(ipv6ToBigInt(cleanIp), allowLocalUpstreams);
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

  const cleanHostname = stripZone(
    stripBrackets(parsed.hostname.toLowerCase())
  );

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

function createSafeLookup(allowLocalUpstreams = env.ALLOW_LOCAL_UPSTREAMS) {
  const allowLocal = Boolean(allowLocalUpstreams);

  return (hostname, options, callback) => {
    let opts = options;
    let cb = callback;

    if (typeof opts === "function") {
      cb = opts;
      opts = {};
    }

    const family = typeof opts === "number" ? opts : opts?.family ?? 0;
    const wantAll = typeof opts === "object" && opts?.all === true;

    dns.lookup(hostname, { family, all: true, verbatim: true }, (err, addresses) => {
      if (err) {
        return cb(err);
      }

      if (!addresses || addresses.length === 0) {
        return cb(
          new AppError(
            400,
            "Hostname resolved to no addresses",
            "UNRESOLVABLE_HOST"
          )
        );
      }

      for (const entry of addresses) {
        if (isBlockedIp(entry.address, allowLocal)) {
          return cb(
            new AppError(
              403,
              `Blocked upstream IP: ${entry.address}`,
              "SSRF_BLOCKED"
            )
          );
        }
      }

      if (wantAll) {
        return cb(null, addresses);
      }

      return cb(null, addresses[0].address, addresses[0].family);
    });
  };
}

module.exports = {
  assertSafeTargetUrl,
  isBlockedIp,
  createSafeLookup,
};
