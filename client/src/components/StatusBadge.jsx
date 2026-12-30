import React from "react";

const BADGE_CLASS_MAP = {
  CLOSED: "badge-emerald",
  HALF_OPEN: "badge-amber",
  OPEN: "badge-crimson",
  DISABLED: "badge-slate",
  FORWARDED: "badge-emerald",
  RATE_LIMITED: "badge-amber",
  CIRCUIT_OPEN: "badge-crimson",
  UPSTREAM_ERROR: "badge-crimson",
  TIMEOUT: "badge-amber",
  ROUTE_DISABLED: "badge-slate",
  SSRF_BLOCKED: "badge-crimson",
};

export default function StatusBadge({ status, showPulse = false }) {
  const key = String(status || "UNKNOWN").toUpperCase();
  const variant = BADGE_CLASS_MAP[key] || "badge-slate";

  return (
    <span className={`badge ${variant}`}>
      {showPulse && key === "OPEN" && <span className="pulse-dot open" />}
      {key}
    </span>
  );
}
