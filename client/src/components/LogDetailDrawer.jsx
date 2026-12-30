import React, { useEffect, useState } from "react";
import { X, AlertTriangle, RotateCw, Play, ArrowUpRight } from "lucide-react";
import { replayLog } from "../api/client";
import StatusBadge from "./StatusBadge";
import CopyButton from "./CopyButton";
import { formatMs } from "../utils/format";

function formatBodyPreview(body) {
  if (body === null || body === undefined || body === "") {
    return "(empty)";
  }
  if (body === "[binary content omitted]") {
    return "[binary content omitted]";
  }
  if (typeof body === "object") {
    return JSON.stringify(body, null, 2);
  }
  try {
    const parsed = JSON.parse(body);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return String(body);
  }
}

function HeadersTable({ headers }) {
  const entries = Object.entries(headers || {});
  if (entries.length === 0) {
    return <pre className="code-panel">(empty)</pre>;
  }

  return (
    <div
      style={{
        background: "var(--bg-canvas)",
        border: "1px solid var(--border-hairline)",
        borderRadius: "var(--radius-sm)",
        overflow: "hidden",
      }}
    >
      <table className="header-table">
        <tbody>
          {entries.map(([key, value]) => (
            <tr key={key}>
              <td>{key}</td>
              <td>
                {value === "[REDACTED]" ? (
                  <span className="redacted-pill">[REDACTED]</span>
                ) : (
                  String(value)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LogDetailDrawer({
  open,
  loading,
  log,
  onClose,
  onOpenParentLog,
  onReplaySuccess,
  onToast,
}) {
  const [activeTab, setActiveTab] = useState("reqHeaders");
  const [replaying, setReplaying] = useState(false);
  const [replayResult, setReplayResult] = useState(null);

  useEffect(() => {
    setReplayResult(null);
    setActiveTab("reqHeaders");
  }, [log?._id]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const handleReplay = async () => {
    if (!log?._id || log.bodyTruncated) return;
    setReplaying(true);
    try {
      const res = await replayLog(log._id);
      setReplayResult(res.data);
      onToast?.("success", `Replayed request (${res.data.decision})`);
      onReplaySuccess?.();
    } catch (err) {
      onToast?.("error", err.message || "Replay failed");
    } finally {
      setReplaying(false);
    }
  };

  const tabContentMap = {
    reqHeaders: {
      copyText: JSON.stringify(log?.requestHeaders || {}, null, 2),
      node: <HeadersTable headers={log?.requestHeaders} />,
    },
    reqBody: {
      copyText: formatBodyPreview(log?.requestBody),
      node: <pre className="code-panel">{formatBodyPreview(log?.requestBody)}</pre>,
    },
    resHeaders: {
      copyText: JSON.stringify(log?.responseHeaders || {}, null, 2),
      node: <HeadersTable headers={log?.responseHeaders} />,
    },
    resBody: {
      copyText: formatBodyPreview(log?.responseBody),
      node: <pre className="code-panel">{formatBodyPreview(log?.responseBody)}</pre>,
    },
  };

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Request Log Detail"
      onClick={onClose}
    >
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Request Inspector</h2>
            {log && (
              <span className="mono" style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>
                {new Date(log.createdAt).toISOString()}
              </span>
            )}
          </div>
          <button type="button" className="icon-btn" aria-label="Close drawer" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="drawer-body">
          {loading || !log ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div className="skeleton" style={{ height: "96px" }} />
              <div className="skeleton" style={{ height: "220px" }} />
            </div>
          ) : (
            <>
              <div className="kv-grid">
                <div className="kv-item">
                  <span className="kv-label">Method &amp; Path</span>
                  <span className="kv-val mono">
                    <span className="method-badge" style={{ marginRight: "6px" }}>
                      {log.method}
                    </span>
                    {log.path}
                  </span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">Outcome</span>
                  <span className="kv-val" style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                    <strong className="mono">{log.statusCode}</strong>
                    <StatusBadge status={log.decision} />
                    <span className="mono" style={{ color: "var(--accent-cyan)" }}>
                      {formatMs(log.latencyMs)}
                    </span>
                  </span>
                </div>
                <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                  <span className="kv-label">Target URL</span>
                  <span className="kv-val mono">{log.targetUrl}</span>
                </div>
                <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                  <span className="kv-label">Request ID</span>
                  <span className="kv-val mono" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    {log.requestId}
                    <CopyButton text={log.requestId} title="Copy Request ID" />
                  </span>
                </div>
                {log.replayedFromId && (
                  <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                    <span className="kv-label">Lineage</span>
                    <button
                      type="button"
                      className="chip-btn"
                      style={{ alignSelf: "flex-start" }}
                      onClick={() => onOpenParentLog?.(log.replayedFromId)}
                    >
                      Replayed from {String(log.replayedFromId).slice(-8)} <ArrowUpRight size={11} />
                    </button>
                  </div>
                )}
              </div>

              {log.errorMessage && (
                <div className="banner banner-error">
                  <span>{log.errorMessage}</span>
                </div>
              )}

              {log.bodyTruncated && (
                <div className="banner" style={{ background: "var(--accent-amber-soft)", borderColor: "rgba(245, 158, 11, 0.35)", color: "#fde68a" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                    <AlertTriangle size={15} />
                    <span>
                      Payload exceeded 64 KB and was truncated in storage. Replay is disabled to prevent sending partial bodies.
                    </span>
                  </span>
                </div>
              )}

              <div className="form-section">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                  <div className="pill-group">
                    {[
                      { id: "reqHeaders", label: "Req Headers" },
                      { id: "reqBody", label: "Req Body" },
                      { id: "resHeaders", label: "Res Headers" },
                      { id: "resBody", label: "Res Body" },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={`pill-btn ${activeTab === t.id ? "active" : ""}`}
                        onClick={() => setActiveTab(t.id)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <CopyButton
                    text={tabContentMap[activeTab].copyText}
                    title="Copy panel content"
                  />
                </div>
                {tabContentMap[activeTab].node}
              </div>

              <div className="form-section">
                <div className="form-section-header">
                  <span>Request Replay</span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={replaying || Boolean(log.bodyTruncated)}
                    title={
                      log.bodyTruncated
                        ? "Disabled: truncated bodies are rejected (409) by the backend"
                        : "Replay this request through the live gateway pipeline"
                    }
                    onClick={handleReplay}
                  >
                    {replaying ? (
                      <RotateCw size={13} className="spin" />
                    ) : (
                      <Play size={13} />
                    )}
                    <span>{replaying ? "Replaying..." : "Replay Request"}</span>
                  </button>
                </div>

                {replayResult && (
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      borderTop: "1px solid var(--border-hairline)",
                      paddingTop: "10px",
                    }}
                  >
                    <div className="kv-grid">
                      <div className="kv-item">
                        <span className="kv-label">Original</span>
                        <span className="kv-val" style={{ display: "inline-flex", gap: "6px", alignItems: "center" }}>
                          <strong className="mono">{log.statusCode}</strong>
                          <StatusBadge status={log.decision} />
                          <span className="mono">{formatMs(log.latencyMs)}</span>
                        </span>
                      </div>
                      <div className="kv-item">
                        <span className="kv-label">Replay Result</span>
                        <span className="kv-val" style={{ display: "inline-flex", gap: "6px", alignItems: "center" }}>
                          <strong className="mono">{replayResult.statusCode}</strong>
                          <StatusBadge status={replayResult.decision} />
                          <StatusBadge status={replayResult.cbState} />
                          <span className="mono">{formatMs(replayResult.latencyMs)}</span>
                        </span>
                      </div>
                      <div className="kv-item" style={{ gridColumn: "1 / -1" }}>
                        <span className="kv-label">New Request ID</span>
                        <span className="kv-val mono" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                          {replayResult.requestId}
                          <CopyButton text={replayResult.requestId} />
                          {replayResult.retryAfterSec > 0 && (
                            <span className="mini-pill">Retry-After {replayResult.retryAfterSec}s</span>
                          )}
                        </span>
                      </div>
                    </div>
                    <pre className="code-panel">
                      {formatBodyPreview(replayResult.body)}
                    </pre>
                    <div style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>
                      Note: Headers masked as [REDACTED] were omitted during replay. The new replay log will appear after the async batch flush (~2s).
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
