import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Search, Trash2 } from "lucide-react";
import { getLogs, getLogById, clearLogs } from "../api/client";
import StatusBadge from "../components/StatusBadge";
import CopyButton from "../components/CopyButton";
import ConfirmModal from "../components/ConfirmModal";
import LogDetailDrawer from "../components/LogDetailDrawer";
import { formatMs, formatNumber } from "../utils/format";

const DECISIONS = [
  "FORWARDED",
  "RATE_LIMITED",
  "CIRCUIT_OPEN",
  "UPSTREAM_ERROR",
  "TIMEOUT",
  "ROUTE_DISABLED",
  "SSRF_BLOCKED",
];

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const STATUS_GROUPS = ["", "2xx", "3xx", "4xx", "5xx"];

function getStatusColor(status) {
  if (status >= 500) return "var(--accent-crimson)";
  if (status >= 400) return "var(--accent-amber)";
  if (status >= 200 && status < 300) return "var(--accent-emerald)";
  return "var(--accent-cyan)";
}

function formatShortTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", { hour12: false });
}

export default function TrafficLogsPage({
  routes = [],
  initialRouteSlug = "",
  onToast,
}) {
  const [routeSlug, setRouteSlug] = useState(initialRouteSlug);
  const [decision, setDecision] = useState("");
  const [method, setMethod] = useState("");
  const [statusGroup, setStatusGroup] = useState("");
  const [replayedOnly, setReplayedOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [autoRefreshMs, setAutoRefreshMs] = useState(0);

  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pages: 0, limit: 25 });
  const [loading, setLoading] = useState(true);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [selectedLog, setSelectedLog] = useState(null);

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    setRouteSlug(initialRouteSlug);
    setPage(1);
  }, [initialRouteSlug]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getLogs({
        routeSlug,
        decision,
        method,
        statusGroup,
        replayedOnly: replayedOnly ? "true" : undefined,
        search: search.trim(),
        page,
        limit,
      });
      setLogs(res?.data || []);
      setPagination(res?.pagination || { total: 0, page: 1, pages: 0, limit });
    } catch (err) {
      onToast?.("error", err.message || "Failed to load traffic logs");
    } finally {
      setLoading(false);
    }
  }, [routeSlug, decision, method, statusGroup, replayedOnly, search, page, limit, onToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLogs();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  useEffect(() => {
    if (!autoRefreshMs) return undefined;
    const id = setInterval(() => {
      loadLogs();
    }, autoRefreshMs);
    return () => clearInterval(id);
  }, [autoRefreshMs, loadLogs]);

  const openLogDetail = async (id) => {
    setDrawerOpen(true);
    setDrawerLoading(true);
    try {
      const res = await getLogById(id);
      setSelectedLog(res?.data || null);
    } catch (err) {
      onToast?.("error", err.message || "Failed to load log detail");
      setDrawerOpen(false);
    } finally {
      setDrawerLoading(false);
    }
  };

  const handleConfirmClear = async () => {
    setClearing(true);
    try {
      const res = await clearLogs(routeSlug || undefined);
      onToast?.(
        "success",
        `Cleared ${res?.data?.deletedCount ?? 0} log entries`
      );
      setConfirmClearOpen(false);
      setPage(1);
      loadLogs();
    } catch (err) {
      onToast?.("error", err.message || "Failed to clear logs");
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="content-container">
      <div className="card" style={{ gap: "12px" }}>
        <div className="toolbar">
          <div className="toolbar-group">
            <select
              className="control-select"
              aria-label="Filter logs by route"
              value={routeSlug}
              onChange={(e) => {
                setRouteSlug(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Routes</option>
              {routes.map((r) => (
                <option key={r.slug} value={r.slug}>
                  /gateway/{r.slug}
                </option>
              ))}
            </select>

            <select
              className="control-select"
              aria-label="Filter logs by decision"
              value={decision}
              onChange={(e) => {
                setDecision(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Decisions</option>
              {DECISIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <select
              className="control-select"
              aria-label="Filter logs by HTTP method"
              value={method}
              onChange={(e) => {
                setMethod(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Methods</option>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <div className="pill-group" role="group" aria-label="Status class">
              {STATUS_GROUPS.map((grp) => (
                <button
                  key={grp || "all"}
                  type="button"
                  className={`pill-btn ${statusGroup === grp ? "active" : ""}`}
                  onClick={() => {
                    setStatusGroup(grp);
                    setPage(1);
                  }}
                >
                  {grp || "All"}
                </button>
              ))}
            </div>
          </div>

          <div className="toolbar-group">
            <div className="search-box">
              <Search size={14} className="search-icon" />
              <input
                type="text"
                className="input"
                placeholder="Search path or requestId..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <label className="toggle-switch">
              <span
                className={`toggle-track ${replayedOnly ? "on" : ""}`}
                onClick={() => {
                  setReplayedOnly((prev) => !prev);
                  setPage(1);
                }}
              >
                <span className="toggle-thumb" />
              </span>
              <span style={{ fontSize: "12.5px" }}>Replayed only</span>
            </label>

            <select
              className="control-select"
              aria-label="Auto refresh logs"
              value={autoRefreshMs}
              onChange={(e) => setAutoRefreshMs(Number(e.target.value))}
            >
              <option value={0}>Auto: Off</option>
              <option value={5000}>Auto: 5s</option>
              <option value={10000}>Auto: 10s</option>
            </select>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadLogs}
              disabled={loading}
            >
              <RefreshCw size={13} className={loading ? "spin" : ""} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => setConfirmClearOpen(true)}
            >
              <Trash2 size={13} />
              <span>Clear Logs</span>
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Route</th>
                <th>Method</th>
                <th>Path</th>
                <th>Status</th>
                <th>Decision</th>
                <th>Latency</th>
                <th>Request ID</th>
              </tr>
            </thead>
            <tbody>
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: "center", padding: "28px", color: "var(--text-muted)" }}>
                    Loading traffic logs...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: "center", padding: "28px", color: "var(--text-muted)" }}>
                    No matching RequestLog entries found.
                  </td>
                </tr>
              ) : (
                logs.map((row) => (
                  <tr key={row._id} onClick={() => openLogDetail(row._id)}>
                    <td title={row.createdAt} className="mono" style={{ fontSize: "12px", whiteSpace: "nowrap" }}>
                      {formatShortTime(row.createdAt)}
                    </td>
                    <td>
                      <span className="route-slug">/gateway/{row.routeSlug}</span>
                    </td>
                    <td>
                      <span className="method-badge">{row.method}</span>
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span className="truncate-url" title={row.path}>
                          {row.path}
                        </span>
                        {row.replayedFromId && (
                          <span className="mini-pill" style={{ color: "var(--accent-cyan)" }}>
                            REPLAY
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <strong className="mono" style={{ color: getStatusColor(row.statusCode) }}>
                        {row.statusCode}
                      </strong>
                    </td>
                    <td>
                      <StatusBadge status={row.decision} />
                    </td>
                    <td className="mono" style={{ fontSize: "12px" }}>
                      {formatMs(row.latencyMs)}
                    </td>
                    <td>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <span className="mono" style={{ fontSize: "11.5px", color: "var(--text-secondary)" }}>
                          {String(row.requestId || "").slice(0, 8)}
                        </span>
                        <CopyButton text={row.requestId} title="Copy Request ID" />
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination-bar">
          <div>
            Showing <strong className="mono">{formatNumber(logs.length)}</strong> of{" "}
            <strong className="mono">{formatNumber(pagination.total)}</strong> logs
          </div>
          <div className="toolbar-group">
            <select
              className="control-select"
              aria-label="Logs per page"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
            >
              {[25, 50, 100].map((sz) => (
                <option key={sz} value={sz}>
                  {sz} / page
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Prev
            </button>
            <span className="mono" style={{ fontSize: "12px" }}>
              Page {pagination.pages === 0 ? 0 : page} of {pagination.pages}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pagination.pages === 0 || page >= pagination.pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <LogDetailDrawer
        open={drawerOpen}
        loading={drawerLoading}
        log={selectedLog}
        onClose={() => setDrawerOpen(false)}
        onOpenParentLog={(parentId) => openLogDetail(parentId)}
        onReplaySuccess={() => {
          setTimeout(() => {
            loadLogs();
          }, 2500);
        }}
        onToast={onToast}
      />

      <ConfirmModal
        open={confirmClearOpen}
        title="Clear Traffic Logs"
        message={
          routeSlug
            ? `Delete all captured RequestLog records for /gateway/${routeSlug}?`
            : "Delete all captured RequestLog records across all routes?"
        }
        confirmLabel="Clear Logs"
        isBusy={clearing}
        onConfirm={handleConfirmClear}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
