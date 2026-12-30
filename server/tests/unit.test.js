const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  isBlockedIp,
  assertSafeTargetUrl,
  createSafeLookup,
} = require("../src/utils/urlGuard");
const { redactHeaders, truncateBody } = require("../src/utils/sanitize");
const {
  createRouteSchema,
  updateRouteSchema,
} = require("../src/validators/routeValidator");
const {
  metricsQuerySchema,
  listLogsQuerySchema,
} = require("../src/validators/logValidator");

describe("urlGuard unit tests", () => {
  it("blocks special-use IPv4 and IPv6 ranges regardless of allowLocalUpstreams", () => {
    assert.equal(isBlockedIp("169.254.169.254", true), true);
    assert.equal(isBlockedIp("0.0.0.0", true), true);
    assert.equal(isBlockedIp("10.1.2.3", true), true);
    assert.equal(isBlockedIp("198.51.100.1", true), true);
    assert.equal(isBlockedIp("::", true), true);
    assert.equal(isBlockedIp("ff02::1", true), true);
    assert.equal(isBlockedIp("2001:db8::1", true), true);
    assert.equal(isBlockedIp("::ffff:169.254.169.254", true), true);
    assert.equal(isBlockedIp("93.184.216.34", false), false);
  });

  it("toggles loopback access based on allowLocalUpstreams", async () => {
    const allowedV4 = await assertSafeTargetUrl(
      "http://127.0.0.1:5000/mock/echo",
      { allowLocalUpstreams: true }
    );
    assert.equal(allowedV4, "http://127.0.0.1:5000/mock/echo");

    const allowedV6 = await assertSafeTargetUrl("http://[::1]:5000/mock/echo", {
      allowLocalUpstreams: true,
    });
    assert.equal(allowedV6, "http://[::1]:5000/mock/echo");

    await assert.rejects(
      () =>
        assertSafeTargetUrl("http://127.0.0.1:5000/mock/echo", {
          allowLocalUpstreams: false,
        }),
      (err) => err.code === "SSRF_BLOCKED"
    );

    await assert.rejects(
      () =>
        assertSafeTargetUrl("http://metadata.google.internal/computeMetadata/v1/", {
          allowLocalUpstreams: true,
        }),
      (err) => err.code === "SSRF_BLOCKED"
    );
  });

  it("createSafeLookup supports all:true, all:false, and blocks disallowed IPs", async () => {
    await new Promise((resolve, reject) => {
      createSafeLookup(false)("localhost", {}, (err) => {
        try {
          assert.equal(err.code, "SSRF_BLOCKED");
          resolve();
        } catch (assertionErr) {
          reject(assertionErr);
        }
      });
    });

    await new Promise((resolve, reject) => {
      createSafeLookup(true)("localhost", { all: false }, (err, address, family) => {
        try {
          assert.ifError(err);
          assert.ok(address);
          assert.ok(family === 4 || family === 6);
          resolve();
        } catch (assertionErr) {
          reject(assertionErr);
        }
      });
    });

    await new Promise((resolve, reject) => {
      createSafeLookup(true)("localhost", { all: true }, (err, addresses) => {
        try {
          assert.ifError(err);
          assert.ok(Array.isArray(addresses) && addresses.length > 0);
          assert.ok(addresses[0].address);
          resolve();
        } catch (assertionErr) {
          reject(assertionErr);
        }
      });
    });
  });
});

describe("sanitize unit tests", () => {
  it("redacts sensitive headers and normalizes keys", () => {
    const redacted = redactHeaders({
      Authorization: "Bearer secret",
      Cookie: "session=abc",
      "X-API-Key": "k-123",
      "X-Custom": ["a", "b"],
      "X-Skip": undefined,
    });

    assert.deepEqual(redacted, {
      authorization: "[REDACTED]",
      cookie: "[REDACTED]",
      "x-api-key": "[REDACTED]",
      "x-custom": "a, b",
    });
  });

  it("truncates body strictly by UTF-8 byte length", () => {
    const payload = "€".repeat(30000);
    const result = truncateBody(payload, 65536);

    assert.equal(result.truncated, true);
    assert.equal(result.byteLength, 90000);
    assert.ok(Buffer.byteLength(result.text, "utf8") <= 65536);
  });
});

describe("Zod validator unit tests", () => {
  it("validates createRouteSchema and rejects invalid updateRouteSchema payloads", () => {
    const validCreate = createRouteSchema.safeParse({
      name: "Echo API",
      slug: "echo-api",
      targetBaseUrl: "http://127.0.0.1:5000/mock/echo",
      rateLimit: { capacity: 10, refillPerSec: 0.5 },
    });
    assert.equal(validCreate.success, true);

    const decimalCap = updateRouteSchema.safeParse({
      rateLimit: { capacity: 1.5 },
    });
    assert.equal(decimalCap.success, false);
    assert.ok(decimalCap.error.issues.length > 0);

    const emptyNested = updateRouteSchema.safeParse({
      rateLimit: {},
    });
    assert.equal(emptyNested.success, false);

    const emptyTop = updateRouteSchema.safeParse({});
    assert.equal(emptyTop.success, false);
  });

  it("validates metricsQuerySchema and listLogsQuerySchema defaults", () => {
    const metrics = metricsQuerySchema.safeParse({});
    assert.equal(metrics.success, true);
    assert.equal(metrics.data.window, "1h");

    const logs = listLogsQuerySchema.safeParse({
      statusGroup: "2xx",
      replayedOnly: "true",
      page: "2",
      limit: "10",
    });
    assert.equal(logs.success, true);
    assert.equal(logs.data.page, 2);
    assert.equal(logs.data.limit, 10);
  });
});
