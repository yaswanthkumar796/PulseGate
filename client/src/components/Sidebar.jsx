import React from "react";
import { Activity, GitBranch, ScrollText, Zap, Shield } from "lucide-react";
import { formatUptime } from "../utils/format";

const NAV_ITEMS = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "routes", label: "Routes", icon: GitBranch },
  { id: "logs", label: "Traffic Logs", icon: ScrollText },
  { id: "chaos", label: "Chaos Lab", icon: Zap },
];

export default function Sidebar({ activeTab, onSelectTab, health }) {
  const isOnline = Boolean(health?.online);

  return (
    <aside className="sidebar">
      <div>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <Shield size={18} />
          </div>
          <div>
            <div className="brand-title">PulseGate</div>
            <div className="brand-sub">gateway v1.0</div>
          </div>
        </div>

        <nav className="nav-list" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${isActive ? "active" : ""}`}
                onClick={() => onSelectTab(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="sidebar-footer">
        <div className="health-row">
          <span className="health-status">
            <span className={`pulse-dot ${isOnline ? "online" : "offline"}`} />
            {isOnline ? "Online" : "Offline"}
          </span>
          <span className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
            {health?.dbState || "unknown"}
          </span>
        </div>
        <div className="health-meta">
          <span>Uptime</span>
          <span className="mono">
            {isOnline ? formatUptime(health?.uptimeSeconds) : "—"}
          </span>
        </div>
      </div>
    </aside>
  );
}
