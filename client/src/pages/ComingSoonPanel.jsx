import React from "react";
import StatusBadge from "../components/StatusBadge";

const PANEL_DETAILS = {
  routes: {
    title: "Routes & Guardrails Manager",
    badge: "STEP 7",
    description:
      "Create, edit, enable/disable, and delete gateway routes with live SSRF validation and circuit breaker controls.",
    capabilities: [
      "Create and update upstream targetBaseUrl with instant SSRF validation",
      "Tune token-bucket capacity, refillPerSec, and request timeoutMs",
      "Configure circuit breaker thresholds, cooldowns, and trigger manual resets",
    ],
  },
  logs: {
    title: "Traffic Inspector & Replay Drawer",
    badge: "STEP 7",
    description:
      "Filter, paginate, and inspect captured RequestLog records with redacted headers, payloads, and one-click replay.",
    capabilities: [
      "Filter by routeSlug, decision, method, status class (2xx-5xx), and search",
      "Inspect full request/response headers and truncated payload previews",
      "Replay eligible logged requests through /api/logs/:id/replay with lineage tracking",
    ],
  },
  chaos: {
    title: "Burst & Chaos Lab",
    badge: "STEP 7",
    description:
      "Generate controlled traffic bursts against /gateway/:slug and built-in mock upstreams to observe rate limiting and circuit breaking in real time.",
    capabilities: [
      "Fire concurrent request bursts to trigger 429 RATE_LIMITED responses",
      "Drive /mock/flaky failures to watch CLOSED -> OPEN -> HALF_OPEN transitions",
      "Test /mock/slow delays against route timeoutMs for 504 TIMEOUT handling",
    ],
  },
};

export default function ComingSoonPanel({ tab }) {
  const info = PANEL_DETAILS[tab] || PANEL_DETAILS.routes;

  return (
    <div className="content-container">
      <div className="coming-soon-card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <h2 style={{ margin: 0, fontSize: "18px" }}>{info.title}</h2>
          <StatusBadge status={info.badge} />
        </div>
        <p style={{ color: "var(--text-secondary)", marginTop: "10px" }}>
          {info.description}
        </p>
        <ul className="coming-soon-list">
          {info.capabilities.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
