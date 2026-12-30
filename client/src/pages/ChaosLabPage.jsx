import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Square,
  RotateCcw,
  ScrollText,
  Zap,
  Flame,
  Clock,
  Trash2,
  ChevronDown,
  ChevronRight,
  Info,
} from "lucide-react";
import {
  getRoutes,
  resetRouteCircuit,
  sendGatewayRequest,
} from "../api/client";
import StatusBadge from "../components/StatusBadge";
import CopyButton from "../components/CopyButton";
import { formatMs } from "../utils/format";

const PRESETS = [
  { label: "Echo OK", method: "GET", subpath: "" },
  { label: "Flaky 50/50", method: "GET", subpath: "" },
  { label: "Force Fail (?force=fail)", method: "GET", subpath: "?force=fail" },
  { label: "Force OK (?force=ok)", method: "GET", subpath: "?force=ok" },
  { label: "Slow (?delayMs=3000)", method: "GET", subpath: "?delayMs=3000" },
  { label: "Path Hijack (//example.com)", method: "GET", subpath: "//example.com" },
];

function pickDefaultSlug(routeList) {
  if (!routeList || routeList.length === 0) return "";
  if (routeList.some((r) => r.slug === "flaky-demo")) return "flaky-demo";
  if (routeList.some((r) => r.slug === "echo-demo")) return "echo-demo";
  return routeList[0].slug;
}

export default function ChaosLabPage({
  routes: initialRoutes = [],
  initialRouteSlug = "",
  onNavigate,
  onToast,
}) {
  const [routes, setRoutes] = useState(initialRoutes);
  const [selectedSlug, setSelectedSlug] = useState(
    initialRouteSlug || pickDefaultSlug(initialRoutes)
  );
  const [method, setMethod] = useState("GET");
  const [subpath, setSubpath] = useState("");
  const [includeAuth, setIncludeAuth] = useState(true);
  const [bodyText, setBodyText] = useState('{\n  "orderId": 101,\n  "source": "chaos-lab"\n}');

  const [burstCount, setBurstCount] = useState(20);
  const [burstMode, setBurstMode] = useState("parallel");

  const [running, setRunning] = useState(false);
  const [feed, setFeed] = useState([]);
  const [expandedSeq, setExpandedSeq] = useState(null);
  const [resetting, setResetting] = useState(false);

  const abortRef = useRef(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (initialRouteSlug) {
      setSelectedSlug(initialRouteSlug);
    } else if (!selectedSlug && routes.length > 0) {
      setSelectedSlug(pickDefaultSlug(routes));
    }
  }, [initialRouteSlug, routes, selectedSlug]);

  const pollRoutes = useCallback(async () => {
    try {
      const res = await getRoutes();
      const list = res?.data || [];
      setRoutes(list);
      setSelectedSlug((prev) => prev || pickDefaultSlug(list));
    } catch {
      // Keep last known routes during transient poll errors
    }
  }, []);

  useEffect(() => {
    pollRoutes();
    const id = setInterval(pollRoutes, 2000);
    return () => clearInterval(id);
  }, [pollRoutes]);

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, []);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.slug === selectedSlug) || null,
    [routes, selectedSlug]
  );

  const counters = useMemo(() => {
    const sent = feed.length;
    let ok2xx3xx = 0;
    let rateLimited = 0;
    let circuitOpen = 0;
    let errorsTimeouts = 0;
    let sumLatency = 0;
    let maxLatency = 0;
    let lastRetryAfter = null;

    for (const item of feed) {
      if (item.status >= 200 && item.status < 400) ok2xx3xx += 1;
      if (item.status === 429 || item.decision === "RATE_LIMITED") rateLimited += 1;
      if (item.decision === "CIRCUIT_OPEN") circuitOpen += 1;
      if (
        item.status >= 500 &&
        item.decision !== "CIRCUIT_OPEN"
      ) {
        errorsTimeouts += 1;
      }
      sumLatency += item.latencyMs || 0;
      if ((item.latencyMs || 0) > maxLatency) maxLatency = item.latencyMs || 0;
      if (lastRetryAfter === null && item.retryAfter) {
        lastRetryAfter = item.retryAfter;
      }
    }

    return {
      sent,
      ok2xx3xx,
      rateLimited,
      circuitOpen,
      errorsTimeouts,
      avgLatency: sent > 0 ? Math.round(sumLatency / sent) : 0,
      maxLatency,
      lastRetryAfter,
    };
  }, [feed]);

  const appendFeedEntry = useCallback((result) => {
    if (result.aborted) return;
    seqRef.current += 1;
    const entry = {
      seq: seqRef.current,
      time: new Date().toLocaleTimeString("en-US", { hour12: false }),
      ...result,
    };
    setFeed((prev) => [entry, ...prev].slice(0, 50));
  }, []);

  const buildHeaders = () => {
    const headers = {};
    if (includeAuth) {
      headers.Authorization = "Bearer demo-secret-token";
    }
    return headers;
  };

  const dispatchOne = async ({ overrideMethod, overrideSubpath, signal }) => {
    if (!selectedSlug) return null;
    const useMethod = overrideMethod || method;
    const useSubpath = overrideSubpath !== undefined ? overrideSubpath : subpath;
    const result = await sendGatewayRequest({
      slug: selectedSlug,
      subpath: useSubpath,
      method: useMethod,
      headers: buildHeaders(),
      body: ["POST", "PUT", "PATCH"].includes(useMethod) ? bodyText : undefined,
      timeoutMs: Math.max(15000, (selectedRoute?.timeoutMs || 5000) + 3000),
      signal,
    });
    appendFeedEntry(result);
    return result;
  };

  const runScenario = async (fn) => {
    if (!selectedSlug) {
      onToast?.("error", "Select a route first");
      return;
    }
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    try {
      await fn(controller.signal);
    } finally {
      if (abortRef.current === controller) {
        setRunning(false);
        pollRoutes();
      }
    }
  };

  const handleStop = () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    setRunning(false);
  };

  const handleResetCircuit = async () => {
    if (!selectedRoute?._id) return;
    setResetting(true);
    try {
      await resetRouteCircuit(selectedRoute._id);
      onToast?.("success", `Circuit reset for /gateway/${selectedRoute.slug}`);
      pollRoutes();
    } catch (err) {
      onToast?.("error", err.message || "Failed to reset circuit");
    } finally {
      setResetting(false);
    }
  };

  const cbEnabled = selectedRoute?.circuitBreaker?.enabled;
  const cbState = cbEnabled
    ? selectedRoute?.runtimeState?.cbState || "CLOSED"
    : "DISABLED";
  const failures = selectedRoute?.runtimeState?.consecutiveFailures ?? 0;
  const threshold = selectedRoute?.circuitBreaker?.failureThreshold ?? 5;

  return (
    <div className="content-container">
      <div className="card" style={{ gap: "12px" }}>
        <div className="toolbar">
          <div className="toolbar-group">
            <select
              className="control-select"
              aria-label="Select route for Chaos Lab"
              value={selectedSlug}
              onChange={(e) => setSelectedSlug(e.target.value)}
            >
              {routes.length === 0 ? (
                <option value="">No routes available</option>
              ) : (
                routes.map((r) => (
                  <option key={r.slug} value={r.slug}>
                    /gateway/{r.slug} ({r.name})
                  </option>
                ))
              )}
            </select>

            {selectedRoute && (
              <>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px" }}>
                  <span
                    className={`pulse-dot ${selectedRoute.isActive ? "online" : ""}`}
                    style={
                      selectedRoute.isActive
                        ? undefined
                        : { backgroundColor: "var(--accent-slate)" }
                    }
                  />
                  <span>{selectedRoute.isActive ? "Active" : "Paused"}</span>
                </span>

                <StatusBadge status={cbState} showPulse />

                {cbEnabled && (
                  <span className="mini-pill">
                    failures {failures}/{threshold}
                  </span>
                )}

                <span className="mini-pill">
                  {selectedRoute.rateLimit?.enabled
                    ? `${selectedRoute.rateLimit.capacity} cap / ${selectedRoute.rateLimit.refillPerSec}/s`
                    : "RL off"}
                </span>

                <span className="mini-pill">timeout {selectedRoute.timeoutMs} ms</span>
              </>
            )}
          </div>

          <div className="toolbar-group">
            {selectedRoute && (
              <>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    cbState !== "CLOSED" && cbState !== "DISABLED"
                      ? "btn-amber"
                      : "btn-secondary"
                  }`}
                  disabled={resetting}
                  onClick={handleResetCircuit}
                >
                  <RotateCcw size={13} className={resetting ? "spin" : ""} />
                  <span>Reset Circuit</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate?.("logs", { routeSlug: selectedRoute.slug })}
                >
                  <ScrollText size={13} />
                  <span>Open Logs</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Request Builder &amp; Scenario Triggers</h2>
            <span className="card-subtitle">
              Send single requests, concurrent bursts, failure streaks, or timeout probes
            </span>
          </div>
        </div>

        <div className="toolbar">
          <div className="toolbar-group" style={{ flex: 1 }}>
            <select
              className="control-select"
              aria-label="HTTP Method"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <input
              type="text"
              className="input input-mono"
              style={{ flex: 1, minWidth: "220px" }}
              placeholder="/orders?force=ok"
              value={subpath}
              onChange={(e) => setSubpath(e.target.value)}
            />
          </div>

          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={includeAuth}
              onChange={(e) => setIncludeAuth(e.target.checked)}
              style={{ accentColor: "var(--accent-indigo)" }}
            />
            <span style={{ fontSize: "12.5px" }}>
              Include sample <code className="mono">Authorization</code> header
            </span>
          </label>
        </div>

        <div className="chip-row">
          <span style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>Presets:</span>
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="chip-btn"
              onClick={() => {
                setMethod(preset.method);
                setSubpath(preset.subpath);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {["POST", "PUT", "PATCH"].includes(method) && (
          <div className="form-field">
            <label className="form-label" htmlFor="chaos-body">JSON Request Body</label>
            <textarea
              id="chaos-body"
              className="textarea"
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
            />
          </div>
        )}

        <div className="toolbar" style={{ paddingTop: "4px" }}>
          <div className="toolbar-group">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={running || !selectedSlug}
              onClick={() => runScenario((signal) => dispatchOne({ signal }))}
            >
              <Play size={13} />
              <span>Send Single</span>
            </button>

            <div className="toolbar-group" style={{ gap: "6px" }}>
              <select
                className="control-select"
                aria-label="Burst count"
                value={burstCount}
                onChange={(e) => setBurstCount(Number(e.target.value))}
              >
                {[10, 20, 30].map((n) => (
                  <option key={n} value={n}>
                    {n} reqs
                  </option>
                ))}
              </select>
              <select
                className="control-select"
                aria-label="Burst mode"
                value={burstMode}
                onChange={(e) => setBurstMode(e.target.value)}
              >
                <option value="parallel">Parallel</option>
                <option value="sequential">Sequential</option>
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={running || !selectedSlug}
                onClick={() =>
                  runScenario(async (signal) => {
                    if (burstMode === "parallel") {
                      await Promise.all(
                        Array.from({ length: burstCount }, () =>
                          dispatchOne({ signal })
                        )
                      );
                    } else {
                      for (let i = 0; i < burstCount; i += 1) {
                        if (signal.aborted) break;
                        await dispatchOne({ signal });
                      }
                    }
                  })
                }
              >
                <Zap size={13} />
                <span>Send Burst</span>
              </button>
            </div>

            <button
              type="button"
              className="btn btn-amber btn-sm"
              disabled={running || !selectedSlug}
              onClick={() =>
                runScenario(async (signal) => {
                  const count = selectedRoute?.circuitBreaker?.failureThreshold || 3;
                  for (let i = 0; i < count; i += 1) {
                    if (signal.aborted) break;
                    await dispatchOne({
                      overrideMethod: "GET",
                      overrideSubpath: "?force=fail",
                      signal,
                    });
                  }
                })
              }
            >
              <Flame size={13} />
              <span>Trigger Failure Streak ({threshold})</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={running || !selectedSlug}
              onClick={() =>
                runScenario((signal) => {
                  const delayMs = Math.min(
                    15000,
                    (selectedRoute?.timeoutMs || 5000) + 1500
                  );
                  return dispatchOne({
                    overrideMethod: "GET",
                    overrideSubpath: `?delayMs=${delayMs}`,
                    signal,
                  });
                })
              }
            >
              <Clock size={13} />
              <span>Test Timeout</span>
            </button>
          </div>

          {running && (
            <button type="button" className="btn btn-danger btn-sm" onClick={handleStop}>
              <Square size={13} />
              <span>Stop</span>
            </button>
          )}
        </div>

        {selectedSlug && selectedSlug !== "flaky-demo" && (
          <div style={{ fontSize: "12px", color: "var(--text-muted)" }}>
            Tip: Failure Streak sends <code className="mono">?force=fail</code>, which triggers simulated 503s on <code className="mono">/mock/flaky</code> routes (e.g., <code className="mono">flaky-demo</code>).
          </div>
        )}
      </div>

      <div className="chaos-counters">
        <div className="counter-tile">
          <span className="counter-label">Sent</span>
          <span className="counter-val">{counters.sent}</span>
        </div>
        <div className="counter-tile">
          <span className="counter-label">2xx / 3xx</span>
          <span className="counter-val" style={{ color: "var(--accent-emerald)" }}>
            {counters.ok2xx3xx}
          </span>
        </div>
        <div className="counter-tile">
          <span className="counter-label">429 Limited</span>
          <span className="counter-val" style={{ color: "var(--accent-amber)" }}>
            {counters.rateLimited}
          </span>
        </div>
        <div className="counter-tile">
          <span className="counter-label">503 Circuit Open</span>
          <span className="counter-val" style={{ color: "var(--accent-crimson)" }}>
            {counters.circuitOpen}
          </span>
        </div>
        <div className="counter-tile">
          <span className="counter-label">5xx / Timeout</span>
          <span className="counter-val" style={{ color: "var(--accent-crimson)" }}>
            {counters.errorsTimeouts}
          </span>
        </div>
        <div className="counter-tile">
          <span className="counter-label">Avg / Max Lat</span>
          <span className="counter-val" style={{ fontSize: "14px", color: "var(--accent-cyan)" }}>
            {counters.avgLatency} / {counters.maxLatency} ms
          </span>
          {counters.lastRetryAfter !== null && (
            <span className="mono" style={{ fontSize: "11px", color: "var(--accent-amber)" }}>
              Retry-After: {counters.lastRetryAfter}s
            </span>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <h2 className="card-title">Live Request Feed</h2>
            <span className="card-subtitle">
              <Info size={12} style={{ verticalAlign: "-2px", marginRight: "4px" }} />
              Logs flush asynchronously via logBatcher (~2s) before appearing in Traffic Logs
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={feed.length === 0}
            onClick={() => setFeed([])}
          >
            <Trash2 size={13} />
            <span>Clear Feed</span>
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Time</th>
                <th>Status</th>
                <th>Decision</th>
                <th>Circuit</th>
                <th>RL Remaining</th>
                <th>Latency</th>
                <th>Retry-After</th>
                <th>Request ID</th>
              </tr>
            </thead>
            <tbody>
              {feed.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: "center", padding: "28px", color: "var(--text-muted)" }}>
                    Trigger a request or burst above to inspect live gateway responses.
                  </td>
                </tr>
              ) : (
                feed.map((item) => {
                  const isExpanded = expandedSeq === item.seq;
                  return (
                    <React.Fragment key={item.seq}>
                      <tr onClick={() => setExpandedSeq(isExpanded ? null : item.seq)}>
                        <td className="mono">
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                            {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                            {item.seq}
                          </span>
                        </td>
                        <td className="mono" style={{ fontSize: "12px" }}>{item.time}</td>
                        <td>
                          <strong
                            className="mono"
                            style={{
                              color:
                                item.status >= 500
                                  ? "var(--accent-crimson)"
                                  : item.status === 429
                                    ? "var(--accent-amber)"
                                    : item.status >= 200 && item.status < 300
                                      ? "var(--accent-emerald)"
                                      : "var(--text-primary)",
                            }}
                          >
                            {item.status || "ERR"}
                          </strong>
                        </td>
                        <td>
                          <StatusBadge status={item.decision} />
                        </td>
                        <td>
                          <StatusBadge status={item.circuit} />
                        </td>
                        <td className="mono">
                          {item.rateLimitRemaining !== null ? item.rateLimitRemaining : "—"}
                        </td>
                        <td className="mono" style={{ fontSize: "12px" }}>
                          {formatMs(item.latencyMs)}
                          {item.gatewayLatencyMs !== null && (
                            <span style={{ color: "var(--text-muted)", marginLeft: "4px" }}>
                              (gw {item.gatewayLatencyMs}ms)
                            </span>
                          )}
                        </td>
                        <td className="mono">
                          {item.retryAfter ? `${item.retryAfter}s` : "—"}
                        </td>
                        <td>
                          {item.requestId ? (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                              <span className="mono" style={{ fontSize: "11.5px" }}>
                                {item.requestId.slice(0, 8)}
                              </span>
                              <CopyButton text={item.requestId} />
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr style={{ cursor: "default", background: "var(--bg-canvas)" }}>
                          <td colSpan={9}>
                            <pre className="code-panel">
                              {item.bodyJson
                                ? JSON.stringify(item.bodyJson, null, 2)
                                : item.bodyText || item.networkError || "(empty)"}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
