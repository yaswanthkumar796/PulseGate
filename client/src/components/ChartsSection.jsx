import React from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { formatBucketTime, formatMs, formatNumber, formatPercent } from "../utils/format";

const DECISION_COLORS = {
  FORWARDED: "#10b981",
  RATE_LIMITED: "#f59e0b",
  CIRCUIT_OPEN: "#ef4444",
  UPSTREAM_ERROR: "#f43f5e",
  TIMEOUT: "#fb923c",
  ROUTE_DISABLED: "#64748b",
  SSRF_BLOCKED: "#dc2626",
};

const STATUS_CLASS_ORDER = ["2xx", "3xx", "4xx", "5xx", "other"];
const STATUS_CLASS_COLORS = {
  "2xx": "#10b981",
  "3xx": "#22d3ee",
  "4xx": "#f59e0b",
  "5xx": "#ef4444",
  other: "#64748b",
};

function DarkTooltip({ active, payload, label, valueFormatter }) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div className="custom-tooltip">
      {label && <div className="tooltip-label">{label}</div>}
      {payload.map((entry) => (
        <div key={entry.dataKey || entry.name} className="tooltip-row">
          <span className="tooltip-name">
            <span
              className="tooltip-swatch"
              style={{ backgroundColor: entry.color || entry.payload?.fill || "#6366f1" }}
            />
            <span>{entry.name}</span>
          </span>
          <strong className="mono">
            {valueFormatter ? valueFormatter(entry.value) : formatNumber(entry.value)}
          </strong>
        </div>
      ))}
    </div>
  );
}

export default function ChartsSection({
  timeSeries = [],
  byDecision = [],
  byStatusClass = [],
  windowKey = "1h",
}) {
  const formattedSeries = timeSeries.map((pt) => ({
    ...pt,
    label: formatBucketTime(pt.timestamp, windowKey),
  }));

  const hasTimeSeries = formattedSeries.length > 0;

  const totalDecisions = byDecision.reduce((sum, item) => sum + (item.count || 0), 0);
  const decisionData = byDecision.map((item) => ({
    name: item._id,
    value: item.count || 0,
    sharePct: totalDecisions > 0 ? ((item.count || 0) / totalDecisions) * 100 : 0,
    color: DECISION_COLORS[item._id] || "#6366f1",
  }));

  const statusMap = new Map(byStatusClass.map((item) => [item._id, item.count || 0]));
  const statusData = STATUS_CLASS_ORDER.map((cls) => ({
    statusClass: cls,
    count: statusMap.get(cls) || 0,
    fill: STATUS_CLASS_COLORS[cls],
  }));

  return (
    <section className="charts-grid" aria-label="Observability Charts">
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Traffic &amp; Resilience Over Time</h2>
            <span className="card-subtitle">Total, errors, 429 throttles, and 503 circuit breaks</span>
          </div>
        </div>
        <div className="chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={formattedSeries} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <defs>
                <linearGradient id="gradTotal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#232b3b" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={11} tickLine={false} allowDecimals={false} />
              <Tooltip content={<DarkTooltip />} />
              <Area
                type="monotone"
                dataKey="total"
                name="Total"
                stroke="#6366f1"
                fill="url(#gradTotal)"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="errors"
                name="Errors"
                stroke="#ef4444"
                fill="transparent"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="rateLimited"
                name="Rate Limited"
                stroke="#f59e0b"
                fill="transparent"
                strokeWidth={1.75}
              />
              <Area
                type="monotone"
                dataKey="circuitOpen"
                name="Circuit Open"
                stroke="#f43f5e"
                fill="transparent"
                strokeDasharray="4 2"
                strokeWidth={1.75}
              />
            </AreaChart>
          </ResponsiveContainer>
          {!hasTimeSeries && (
            <div className="chart-empty-overlay">No traffic in this window</div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Latency Trend</h2>
            <span className="card-subtitle">Average vs p95 latency across time buckets</span>
          </div>
        </div>
        <div className="chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={formattedSeries} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
              <CartesianGrid stroke="#232b3b" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={11} tickLine={false} unit="ms" />
              <Tooltip content={<DarkTooltip valueFormatter={formatMs} />} />
              <Line
                type="monotone"
                dataKey="avgLatencyMs"
                name="Avg Latency"
                stroke="#94a3b8"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="p95Ms"
                name="p95 Latency"
                stroke="#22d3ee"
                strokeWidth={2.25}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
          {!hasTimeSeries && (
            <div className="chart-empty-overlay">No traffic in this window</div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Decision Breakdown</h2>
            <span className="card-subtitle">Gateway enforcement outcomes</span>
          </div>
        </div>
        <div className="chart-box">
          {decisionData.length === 0 ? (
            <div className="chart-empty-overlay">No traffic in this window</div>
          ) : (
            <div className="decision-layout">
              <div style={{ width: "100%", height: "220px" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={decisionData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {decisionData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<DarkTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="decision-legend">
                {decisionData.map((item) => (
                  <div key={item.name} className="decision-legend-row">
                    <span className="tooltip-name">
                      <span
                        className="tooltip-swatch"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="mono" style={{ fontSize: "11.5px" }}>
                        {item.name}
                      </span>
                    </span>
                    <span className="mono" style={{ color: "var(--text-primary)" }}>
                      {formatNumber(item.value)} ({formatPercent(item.sharePct)})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">HTTP Status Classes</h2>
            <span className="card-subtitle">Response distribution by status family</span>
          </div>
        </div>
        <div className="chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={statusData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid stroke="#232b3b" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="statusClass" stroke="#64748b" fontSize={12} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={11} tickLine={false} allowDecimals={false} />
              <Tooltip content={<DarkTooltip />} />
              <Bar dataKey="count" name="Requests" radius={[5, 5, 0, 0]}>
                {statusData.map((entry) => (
                  <Cell key={entry.statusClass} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          {totalDecisions === 0 && (
            <div className="chart-empty-overlay">No traffic in this window</div>
          )}
        </div>
      </div>
    </section>
  );
}
