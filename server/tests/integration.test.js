const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const mongoose = require("mongoose");

const env = require("../src/config/env");
const logBatcher = require("../src/services/logBatcher");
const RequestLog = require("../src/models/RequestLog");
const app = require("../src/app");

let server;
let baseUrl;

function buildTestMongoUri(uriString) {
  const parsed = new URL(uriString);
  parsed.pathname = "/pulsegate_test";
  return parsed.toString();
}

describe("PulseGate integration tests", () => {
  before(async () => {
    await mongoose.connect(buildTestMongoUri(env.MONGO_URI));
    await mongoose.connection.dropDatabase();
    logBatcher.start();

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await logBatcher.shutdown();
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it("serves /api/health, unified 404 JSON, and echoes X-Request-ID", async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: { "x-request-id": "test-health-id-1" },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("x-request-id"), "test-health-id-1");
    const healthJson = await healthRes.json();
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.service, "pulsegate");
    assert.equal(healthJson.dbState, "connected");
    assert.ok(healthJson.logBatcher);

    const notFoundRes = await fetch(`${baseUrl}/api/non-existent-endpoint`, {
      headers: { "x-request-id": "test-404-id" },
    });
    assert.equal(notFoundRes.status, 404);
    const notFoundJson = await notFoundRes.json();
    assert.deepEqual(notFoundJson, {
      success: false,
      code: "NOT_FOUND",
      message: "Route not found: GET /api/non-existent-endpoint",
      errors: null,
      requestId: "test-404-id",
    });
  });

  it("completes Route CRUD lifecycle with atomic $min clamping and security checks", async () => {
    const createRes = await fetch(`${baseUrl}/api/routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "CRUD Test Route",
        slug: "crud-test-route",
        targetBaseUrl: `${baseUrl}/mock/echo`,
        rateLimit: { enabled: true, capacity: 10, refillPerSec: 3 },
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).data;
    assert.equal(created.runtimeState.tokens, 10);

    const listRes = await fetch(`${baseUrl}/api/routes?search=crud-test`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.count, 1);

    const lowerRes = await fetch(`${baseUrl}/api/routes/${created._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rateLimit: { capacity: 4 } }),
    });
    assert.equal(lowerRes.status, 200);
    const lowered = (await lowerRes.json()).data;
    assert.equal(lowered.rateLimit.capacity, 4);
    assert.equal(lowered.rateLimit.refillPerSec, 3);
    assert.equal(lowered.runtimeState.tokens, 4);

    const raiseRes = await fetch(`${baseUrl}/api/routes/${created._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rateLimit: { capacity: 20 } }),
    });
    assert.equal(raiseRes.status, 200);
    const raised = (await raiseRes.json()).data;
    assert.equal(raised.rateLimit.capacity, 20);
    assert.equal(raised.runtimeState.tokens, 4);

    const dupRes = await fetch(`${baseUrl}/api/routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Dup",
        slug: "crud-test-route",
        targetBaseUrl: `${baseUrl}/mock/echo`,
      }),
    });
    assert.equal(dupRes.status, 409);

    const ssrfRes = await fetch(`${baseUrl}/api/routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "SSRF",
        slug: "ssrf-route",
        targetBaseUrl: "http://169.254.169.254/latest/meta-data/",
      }),
    });
    assert.equal(ssrfRes.status, 403);

    const invalidPatchRes = await fetch(`${baseUrl}/api/routes/${created._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rateLimit: {} }),
    });
    assert.equal(invalidPatchRes.status, 400);

    const resetRes = await fetch(
      `${baseUrl}/api/routes/${created._id}/reset-circuit`,
      { method: "POST" }
    );
    assert.equal(resetRes.status, 200);
    const resetData = (await resetRes.json()).data;
    assert.equal(resetData.runtimeState.tokens, 20);

    const delRes = await fetch(`${baseUrl}/api/routes/${created._id}`, {
      method: "DELETE",
    });
    assert.equal(delRes.status, 200);
  });

  it("enforces atomic token bucket concurrency (6 allowed, 14 rate-limited)", async () => {
    const createRes = await fetch(`${baseUrl}/api/routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Concurrency RL",
        slug: "concurrency-rl",
        targetBaseUrl: `${baseUrl}/mock/echo`,
        rateLimit: { enabled: true, capacity: 6, refillPerSec: 0.1 },
        circuitBreaker: { enabled: false },
      }),
    });
    assert.equal(createRes.status, 201);

    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        fetch(`${baseUrl}/gateway/concurrency-rl/test`)
      )
    );

    const okResponses = responses.filter((r) => r.status === 200);
    const rlResponses = responses.filter((r) => r.status === 429);

    assert.equal(okResponses.length, 6);
    assert.equal(rlResponses.length, 14);

    for (const r of rlResponses) {
      assert.equal(r.headers.get("x-pulsegate-decision"), "RATE_LIMITED");
      assert.ok(r.headers.get("retry-after"));
    }
  });

  it("enforces circuit breaker lifecycle, timeout 504, and disabled route 503", async () => {
    const cbCreate = await fetch(`${baseUrl}/api/routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "CB Lifecycle",
        slug: "cb-lifecycle",
        targetBaseUrl: `${baseUrl}/mock/flaky`,
        rateLimit: { enabled: false },
        circuitBreaker: {
          enabled: true,
          failureThreshold: 3,
          cooldownMs: 1000,
          halfOpenMaxProbes: 1,
        },
      }),
    });
    assert.equal(cbCreate.status, 201);

    for (let i = 0; i < 3; i += 1) {
      const failRes = await fetch(`${baseUrl}/gateway/cb-lifecycle?force=fail`);
      assert.equal(failRes.status, 503);
    }

    const openRes = await fetch(`${baseUrl}/gateway/cb-lifecycle?force=ok`);
    assert.equal(openRes.status, 503);
    assert.equal(openRes.headers.get("x-pulsegate-decision"), "CIRCUIT_OPEN");

    await new Promise((resolve) => setTimeout(resolve, 1100));

    const [probeA, probeB] = await Promise.all([
      fetch(`${baseUrl}/gateway/cb-lifecycle?force=ok&delay=10`),
      fetch(`${baseUrl}/gateway/cb-lifecycle?force=ok&delay=10`),
    ]);

    const statuses = [probeA.status, probeB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 503]);

    const slowCreate = await fetch(`${baseUrl}/api/routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Slow Timeout",
        slug: "slow-timeout",
        targetBaseUrl: `${baseUrl}/mock/slow`,
        timeoutMs: 250,
        rateLimit: { enabled: false },
        circuitBreaker: { enabled: false },
      }),
    });
    assert.equal(slowCreate.status, 201);

    const timeoutRes = await fetch(`${baseUrl}/gateway/slow-timeout?delayMs=1000`);
    assert.equal(timeoutRes.status, 504);
    assert.equal(timeoutRes.headers.get("x-pulsegate-decision"), "TIMEOUT");

    const disabledCreate = await fetch(`${baseUrl}/api/routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Disabled Route",
        slug: "disabled-route",
        targetBaseUrl: `${baseUrl}/mock/echo`,
        isActive: false,
      }),
    });
    assert.equal(disabledCreate.status, 201);

    const disabledRes = await fetch(`${baseUrl}/gateway/disabled-route`);
    assert.equal(disabledRes.status, 503);
    assert.equal(disabledRes.headers.get("x-pulsegate-decision"), "ROUTE_DISABLED");
  });

  it("logs redacted headers/bodies, prevents path hijacking, serves metrics, and replays logs", async () => {
    const echoCreate = await fetch(`${baseUrl}/api/routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Replay Echo",
        slug: "replay-echo",
        targetBaseUrl: `${baseUrl}/mock/echo`,
        rateLimit: { enabled: false },
        circuitBreaker: { enabled: false },
      }),
    });
    assert.equal(echoCreate.status, 201);

    const postRes = await fetch(`${baseUrl}/gateway/replay-echo/orders?env=test`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer super-secret-token",
        "X-Custom-Trace": "trace-abc",
      },
      body: JSON.stringify({ hello: "pulsegate" }),
    });
    assert.equal(postRes.status, 200);

    const hijackRes = await fetch(`${baseUrl}/gateway/replay-echo//example.com`);
    assert.equal(hijackRes.status, 200);
    const hijackJson = await hijackRes.json();
    assert.equal(hijackJson.mock, "echo");

    await logBatcher.flushNow();

    const stored = await RequestLog.findOne({
      routeSlug: "replay-echo",
      method: "POST",
    }).lean();
    assert.ok(stored);
    assert.equal(stored.requestHeaders.authorization, "[REDACTED]");
    assert.equal(stored.requestHeaders["x-custom-trace"], "trace-abc");
    assert.equal(stored.requestBody, JSON.stringify({ hello: "pulsegate" }));

    const metricsRes = await fetch(`${baseUrl}/api/metrics/overview?window=1h`);
    assert.equal(metricsRes.status, 200);
    const metrics = (await metricsRes.json()).data;
    assert.ok(metrics.summary.totalRequests > 0);
    assert.ok(metrics.summary.rps > 0);
    assert.ok(metrics.summary.errorRatePct >= 0);
    assert.ok(metrics.summary.p50Ms <= metrics.summary.p95Ms);
    assert.ok(metrics.summary.p95Ms <= metrics.summary.p99Ms);
    assert.ok(Array.isArray(metrics.byDecision) && metrics.byDecision.length > 0);
    assert.ok(Array.isArray(metrics.byRoute) && metrics.byRoute.length > 0);
    assert.ok(Array.isArray(metrics.timeSeries) && metrics.timeSeries.length > 0);
    assert.ok(Array.isArray(metrics.routes) && metrics.routes.length > 0);

    const logsRes = await fetch(
      `${baseUrl}/api/logs?routeSlug=replay-echo&statusGroup=2xx&page=1&limit=10`
    );
    assert.equal(logsRes.status, 200);
    const logsJson = await logsRes.json();
    assert.ok(logsJson.data.length >= 2);
    assert.equal(logsJson.data[0].requestBody, undefined);

    const detailRes = await fetch(`${baseUrl}/api/logs/${stored._id}`);
    assert.equal(detailRes.status, 200);
    const detailJson = (await detailRes.json()).data;
    assert.equal(detailJson.requestBody, JSON.stringify({ hello: "pulsegate" }));

    const replayRes = await fetch(`${baseUrl}/api/logs/${stored._id}/replay`, {
      method: "POST",
    });
    assert.equal(replayRes.status, 200);
    const replayData = (await replayRes.json()).data;
    assert.equal(replayData.replayedFromId, String(stored._id));
    assert.equal(replayData.decision, "FORWARDED");
    assert.equal(replayData.body.headers.authorization, undefined);
    assert.equal(replayData.body.headers["x-custom-trace"], "trace-abc");

    await logBatcher.flushNow();

    const replayedLog = await RequestLog.findOne({
      replayedFromId: stored._id,
    }).lean();
    assert.ok(replayedLog);
    assert.equal(String(replayedLog.replayedFromId), String(stored._id));

    const clearRes = await fetch(`${baseUrl}/api/logs?routeSlug=replay-echo`, {
      method: "DELETE",
    });
    assert.equal(clearRes.status, 200);
    const clearData = (await clearRes.json()).data;
    assert.ok(clearData.deletedCount >= 3);
  });
});
