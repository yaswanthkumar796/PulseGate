import React from "react";
import { RefreshCw } from "lucide-react";

const TIME_WINDOWS = ["5m", "15m", "1h", "6h", "24h", "7d"];

const REFRESH_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "5s", value: 5000 },
  { label: "15s", value: 15000 },
  { label: "30s", value: 30000 },
];

export default function TopBar({
  title,
  subtitle,
  showOverviewControls,
  windowKey,
  onWindowChange,
  routeSlug,
  onRouteSlugChange,
  routes,
  refreshIntervalMs,
  onRefreshIntervalChange,
  onManualRefresh,
  isRefreshing,
}) {
  return (
    <header className="topbar">
      <div className="topbar-title-group">
        <h1 className="topbar-title">{title}</h1>
        {subtitle && <span className="topbar-subtitle">{subtitle}</span>}
      </div>

      {showOverviewControls && (
        <div className="topbar-controls">
          <div className="pill-group" role="group" aria-label="Time window">
            {TIME_WINDOWS.map((win) => (
              <button
                key={win}
                type="button"
                className={`pill-btn ${windowKey === win ? "active" : ""}`}
                onClick={() => onWindowChange(win)}
              >
                {win}
              </button>
            ))}
          </div>

          <select
            className="control-select"
            aria-label="Filter by route"
            value={routeSlug}
            onChange={(e) => onRouteSlugChange(e.target.value)}
          >
            <option value="">All Routes</option>
            {(routes || []).map((r) => (
              <option key={r.slug} value={r.slug}>
                /gateway/{r.slug}
              </option>
            ))}
          </select>

          <select
            className="control-select"
            aria-label="Auto refresh interval"
            value={refreshIntervalMs}
            onChange={(e) => onRefreshIntervalChange(Number(e.target.value))}
          >
            {REFRESH_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Auto: {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="refresh-btn"
            onClick={onManualRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw size={14} className={isRefreshing ? "spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      )}
    </header>
  );
}
