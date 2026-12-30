import React, { useCallback, useEffect, useState } from "react";
import {
  Plus,
  RefreshCw,
  Search,
  RotateCcw,
  Zap,
  ScrollText,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  getRoutes,
  updateRoute,
  deleteRoute,
  resetRouteCircuit,
} from "../api/client";
import StatusBadge from "../components/StatusBadge";
import CopyButton from "../components/CopyButton";
import ConfirmModal from "../components/ConfirmModal";
import RouteFormModal from "../components/RouteFormModal";

export default function RoutesPage({ onNavigate, onRoutesChanged, onToast }) {
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [togglingId, setTogglingId] = useState(null);
  const [resettingId, setResettingId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState(null);
  const [deletingRoute, setDeletingRoute] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadRoutes = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter === "active") params.isActive = "true";
      if (statusFilter === "paused") params.isActive = "false";
      const res = await getRoutes(params);
      const list = res?.data || [];
      setRoutes(list);
      if (!search.trim() && statusFilter === "all") {
        onRoutesChanged?.(list);
      }
    } catch (err) {
      onToast?.("error", err.message || "Failed to load routes");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, onRoutesChanged, onToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadRoutes();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadRoutes]);

  const handleToggleActive = async (route) => {
    setTogglingId(route._id);
    try {
      const res = await updateRoute(route._id, { isActive: !route.isActive });
      setRoutes((prev) =>
        prev.map((item) => (item._id === route._id ? res.data : item))
      );
      onToast?.(
        "success",
        `${route.slug} ${res.data.isActive ? "activated" : "paused"}`
      );
    } catch (err) {
      onToast?.("error", err.message || "Failed to toggle route");
    } finally {
      setTogglingId(null);
    }
  };

  const handleResetCircuit = async (route) => {
    setResettingId(route._id);
    try {
      const res = await resetRouteCircuit(route._id);
      setRoutes((prev) =>
        prev.map((item) => (item._id === route._id ? res.data : item))
      );
      onToast?.("success", `Circuit reset for /gateway/${route.slug}`);
    } catch (err) {
      onToast?.("error", err.message || "Failed to reset circuit");
    } finally {
      setResettingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRoute) return;
    setIsDeleting(true);
    try {
      const res = await deleteRoute(deletingRoute._id);
      const deletedCount = res?.data?.deletedLogsCount ?? 0;
      onToast?.(
        "success",
        `Deleted ${deletingRoute.slug} (${deletedCount} logs removed)`
      );
      setDeletingRoute(null);
      loadRoutes();
    } catch (err) {
      onToast?.("error", err.message || "Failed to delete route");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="content-container">
      <div className="toolbar">
        <div className="toolbar-group">
          <div className="search-box">
            <Search size={14} className="search-icon" />
            <input
              type="text"
              className="input"
              placeholder="Search name, slug, or URL..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="pill-group" role="group" aria-label="Status filter">
            {[
              { id: "all", label: "All" },
              { id: "active", label: "Active" },
              { id: "paused", label: "Paused" },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`pill-btn ${statusFilter === pill.id ? "active" : ""}`}
                onClick={() => setStatusFilter(pill.id)}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={loadRoutes}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingRoute(null);
              setFormOpen(true);
            }}
          >
            <Plus size={15} />
            <span>New Route</span>
          </button>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Route</th>
                <th>Upstream Target</th>
                <th>Active</th>
                <th>Circuit Breaker</th>
                <th>Rate Limit / Timeout</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && routes.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "28px", color: "var(--text-muted)" }}>
                    Loading routes...
                  </td>
                </tr>
              ) : routes.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "32px" }}>
                    <div style={{ color: "var(--text-muted)", marginBottom: "12px" }}>
                      No routes match the current filter.
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setEditingRoute(null);
                        setFormOpen(true);
                      }}
                    >
                      <Plus size={14} />
                      <span>New Route</span>
                    </button>
                  </td>
                </tr>
              ) : (
                routes.map((route) => {
                  const cbEnabled = route.circuitBreaker?.enabled;
                  const cbState = cbEnabled
                    ? route.runtimeState?.cbState || "CLOSED"
                    : "DISABLED";
                  const failures = route.runtimeState?.consecutiveFailures ?? 0;
                  const threshold = route.circuitBreaker?.failureThreshold ?? 5;
                  const highlightReset = cbState !== "CLOSED" && cbState !== "DISABLED" || failures > 0;
                  const gatewayUrl = `${window.location.origin}/gateway/${route.slug}`;

                  return (
                    <tr key={route._id} style={{ cursor: "default" }}>
                      <td>
                        <div className="route-name-cell">
                          <span style={{ fontWeight: 600 }}>{route.name}</span>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                            <span className="route-slug">/gateway/{route.slug}</span>
                            <CopyButton text={gatewayUrl} title="Copy gateway URL" />
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className="truncate-url" title={route.targetBaseUrl}>
                          {route.targetBaseUrl}
                        </span>
                      </td>
                      <td>
                        <label className="toggle-switch">
                          <span
                            className={`toggle-track ${route.isActive ? "on" : ""}`}
                            onClick={() => {
                              if (togglingId !== route._id) handleToggleActive(route);
                            }}
                          >
                            <span className="toggle-thumb" />
                          </span>
                        </label>
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <StatusBadge status={cbState} showPulse />
                          {cbEnabled && (
                            <span className="mono" style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>
                              {failures}/{threshold}
                            </span>
                          )}
                          <button
                            type="button"
                            className={`btn btn-sm ${highlightReset ? "btn-amber" : "btn-secondary"}`}
                            disabled={resettingId === route._id}
                            onClick={() => handleResetCircuit(route)}
                            title="Reset circuit breaker and refill tokens"
                          >
                            <RotateCcw size={12} className={resettingId === route._id ? "spin" : ""} />
                            <span>Reset Circuit</span>
                          </button>
                        </div>
                      </td>
                      <td>
                        <div className="mono" style={{ fontSize: "12px" }}>
                          {route.rateLimit?.enabled
                            ? `${route.rateLimit.capacity} burst · ${route.rateLimit.refillPerSec}/s`
                            : "Rate limit disabled"}
                        </div>
                        <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                          timeout {route.timeoutMs} ms
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: "6px" }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => onNavigate?.("chaos", { routeSlug: route.slug })}
                            title="Test in Chaos Lab"
                          >
                            <Zap size={12} />
                            <span>Test in Lab</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => onNavigate?.("logs", { routeSlug: route.slug })}
                            title="View route logs"
                          >
                            <ScrollText size={12} />
                            <span>Logs</span>
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Edit route"
                            onClick={() => {
                              setEditingRoute(route);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Delete route"
                            style={{ color: "var(--accent-crimson)" }}
                            onClick={() => setDeletingRoute(route)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <RouteFormModal
        open={formOpen}
        route={editingRoute}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false);
          loadRoutes();
        }}
        onToast={onToast}
      />

      <ConfirmModal
        open={Boolean(deletingRoute)}
        title="Delete Gateway Route"
        message={
          deletingRoute
            ? `Delete /gateway/${deletingRoute.slug}? This will also cascade-delete all RequestLog records associated with this route.`
            : ""
        }
        confirmLabel="Delete Route"
        isBusy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingRoute(null)}
      />
    </div>
  );
}
