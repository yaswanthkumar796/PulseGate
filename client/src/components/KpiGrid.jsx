import React from "react";
import {
  Activity,
  AlertTriangle,
  Gauge,
  ShieldAlert,
  Timer,
  Database,
} from "lucide-react";
import {
  formatNumber,
  formatMs,
  formatPercent,
  formatRps,
} from "../utils/format";

export default function KpiGrid({ summary, logBatcher }) {
  const totalRequests = summary?.totalRequests ?? 0;
  const rps = summary?.rps ?? 0;
  const errorRatePct = summary?.errorRatePct ?? 0;
  const errorCount = summary?.errorCount ?? 0;
  const rateLimitedCount = summary?.rateLimitedCount ?? 0;
  const throttleRatePct = summary?.throttleRatePct ?? 0;
  const circuitOpenCount = summary?.circuitOpenCount ?? 0;
  const p50Ms = summary?.p50Ms ?? 0;
  const p95Ms = summary?.p95Ms ?? 0;
  const p99Ms = summary?.p99Ms ?? 0;
  const avgLatencyMs = summary?.avgLatencyMs ?? 0;

  const flushedCount = logBatcher?.flushedCount ?? 0;
  const pendingCount = logBatcher?.pending ?? 0;
  const droppedCount = logBatcher?.droppedCount ?? 0;

  const errorAccent =
    errorRatePct >= 10
      ? "accent-crimson"
      : errorRatePct >= 2
        ? "accent-amber"
        : "accent-emerald";

  return (
    <section className="kpi-grid" aria-label="Key Performance Indicators">
      <div className="kpi-card">
        <div className="kpi-header">
          <span>Total Requests</span>
          <Activity size={15} />
        </div>
        <div className="kpi-value">{formatNumber(totalRequests)}</div>
        <div className="kpi-sub">
          <span className="mono">{formatRps(rps)}</span>
          <span>window average</span>
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-header">
          <span>Error Rate</span>
          <AlertTriangle size={15} />
        </div>
        <div className={`kpi-value ${errorAccent}`}>
          {formatPercent(errorRatePct)}
        </div>
        <div className="kpi-sub">
          <span className="mono">{formatNumber(errorCount)}</span>
          <span>5xx / upstream / timeout</span>
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-header">
          <span>Rate Limited</span>
          <Gauge size={15} />
        </div>
        <div className="kpi-value accent-amber">
          {formatNumber(rateLimitedCount)}
        </div>
        <div className="kpi-sub">
          <span className="mono">{formatPercent(throttleRatePct)}</span>
          <span>HTTP 429 throttled</span>
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-header">
          <span>Circuit Open</span>
          <ShieldAlert size={15} />
        </div>
        <div
          className={`kpi-value ${
            circuitOpenCount > 0 ? "accent-crimson" : ""
          }`}
        >
          {formatNumber(circuitOpenCount)}
        </div>
        <div className="kpi-sub">
          <span>HTTP 503 fast-fail responses</span>
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-header">
          <span>Latency Percentiles</span>
          <Timer size={15} />
        </div>
        <div className="kpi-value accent-cyan">{formatMs(p95Ms)}</div>
        <div className="kpi-sub">
          <span className="mini-pill">p50 {formatMs(p50Ms)}</span>
          <span className="mini-pill">avg {formatMs(avgLatencyMs)}</span>
          <span className="mini-pill">p99 {formatMs(p99Ms)}</span>
        </div>
      </div>

      <div className="kpi-card">
        <div className="kpi-header">
          <span>Async Log Batcher</span>
          <Database size={15} />
        </div>
        <div className="kpi-value">{formatNumber(flushedCount)}</div>
        <div className="kpi-sub">
          <span className="mini-pill">pending {formatNumber(pendingCount)}</span>
          <span className="mini-pill">dropped {formatNumber(droppedCount)}</span>
        </div>
      </div>
    </section>
  );
}
