import React from "react";
import StatusBadge from "./StatusBadge";
import { formatMs, formatNumber } from "../utils/format";

export default function RouteHealthTable({
  routes = [],
  byRoute = [],
  selectedRouteSlug,
  onSelectRouteSlug,
}) {
  const statsBySlug = new Map(byRoute.map((item) => [item.routeSlug, item]));

  return (
    <section className="card" aria-label="Route Health">
      <div className="card-header">
        <div>
          <h2 className="card-title">Route Health &amp; Policy State</h2>
          <span className="card-subtitle">
            Click a row to filter Overview metrics to that route
          </span>
        </div>
        {selectedRouteSlug && (
          <button
            type="button"
            className="refresh-btn"
            onClick={() => onSelectRouteSlug("")}
          >
            Clear Filter
          </button>
        )}
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Route</th>
              <th>Upstream URL</th>
              <th>Status</th>
              <th>Circuit Breaker</th>
              <th>Rate Limit Policy</th>
              <th>Requests</th>
              <th>Errors</th>
              <th>p95 Latency</th>
            </tr>
          </thead>
          <tbody>
            {routes.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: "24px" }}>
                  No routes configured yet.
                </td>
              </tr>
            ) : (
              routes.map((route) => {
                const stats = statsBySlug.get(route.slug);
                const isSelected = selectedRouteSlug === route.slug;
                const cbEnabled = route.circuitBreaker?.enabled;
                const cbState = cbEnabled
                  ? route.runtimeState?.cbState || "CLOSED"
                  : "DISABLED";
                const failures = route.runtimeState?.consecutiveFailures ?? 0;
                const threshold = route.circuitBreaker?.failureThreshold ?? 5;

                return (
                  <tr
                    key={route._id || route.slug}
                    className={isSelected ? "selected-row" : ""}
                    onClick={() =>
                      onSelectRouteSlug(isSelected ? "" : route.slug)
                    }
                  >
                    <td>
                      <div className="route-name-cell">
                        <span style={{ fontWeight: 600 }}>{route.name}</span>
                        <span className="route-slug">/gateway/{route.slug}</span>
                      </div>
                    </td>
                    <td>
                      <span className="truncate-url" title={route.targetBaseUrl}>
                        {route.targetBaseUrl}
                      </span>
                    </td>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        <span
                          className={`pulse-dot ${route.isActive ? "online" : ""}`}
                          style={
                            route.isActive
                              ? undefined
                              : { backgroundColor: "var(--accent-slate)" }
                          }
                        />
                        <span>{route.isActive ? "Active" : "Paused"}</span>
                      </span>
                    </td>
                    <td>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                        <StatusBadge status={cbState} showPulse />
                        {cbEnabled && (
                          <span className="mono" style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>
                            {failures}/{threshold}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      {route.rateLimit?.enabled ? (
                        <span className="mono" style={{ fontSize: "12px" }}>
                          {route.rateLimit.capacity} cap / {route.rateLimit.refillPerSec}/s
                        </span>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>Bypassed</span>
                      )}
                    </td>
                    <td>{formatNumber(stats?.total ?? 0)}</td>
                    <td
                      style={{
                        color: (stats?.errors ?? 0) > 0 ? "var(--accent-crimson)" : "var(--text-primary)",
                      }}
                    >
                      {formatNumber(stats?.errors ?? 0)}
                    </td>
                    <td>{stats ? formatMs(stats.p95Ms) : "—"}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
