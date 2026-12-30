import React, { useEffect, useState } from "react";
import { X, AlertCircle } from "lucide-react";
import { createRoute, updateRoute } from "../api/client";

const MOCK_CHIPS = [
  { label: "/mock/echo", url: "http://127.0.0.1:5000/mock/echo" },
  { label: "/mock/flaky", url: "http://127.0.0.1:5000/mock/flaky" },
  { label: "/mock/slow", url: "http://127.0.0.1:5000/mock/slow" },
];

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

function toInitialForm(route) {
  if (!route) {
    return {
      name: "",
      slug: "",
      targetBaseUrl: "http://127.0.0.1:5000/mock/echo",
      isActive: true,
      stripPrefix: true,
      timeoutMs: 5000,
      rateLimit: {
        enabled: true,
        capacity: 10,
        refillPerSec: 2,
      },
      circuitBreaker: {
        enabled: true,
        failureThreshold: 5,
        cooldownMs: 15000,
        halfOpenMaxProbes: 1,
      },
    };
  }

  return {
    name: route.name || "",
    slug: route.slug || "",
    targetBaseUrl: route.targetBaseUrl || "",
    isActive: route.isActive ?? true,
    stripPrefix: route.stripPrefix ?? true,
    timeoutMs: route.timeoutMs ?? 5000,
    rateLimit: {
      enabled: route.rateLimit?.enabled ?? true,
      capacity: route.rateLimit?.capacity ?? 10,
      refillPerSec: route.rateLimit?.refillPerSec ?? 2,
    },
    circuitBreaker: {
      enabled: route.circuitBreaker?.enabled ?? true,
      failureThreshold: route.circuitBreaker?.failureThreshold ?? 5,
      cooldownMs: route.circuitBreaker?.cooldownMs ?? 15000,
      halfOpenMaxProbes: route.circuitBreaker?.halfOpenMaxProbes ?? 1,
    },
  };
}

export default function RouteFormModal({ open, route, onClose, onSaved, onToast }) {
  const isEdit = Boolean(route?._id);
  const [form, setForm] = useState(() => toInitialForm(route));
  const [slugTouched, setSlugTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    if (open) {
      setForm(toInitialForm(route));
      setSlugTouched(Boolean(route?._id));
      setFormError("");
      setFieldErrors({});
    }
  }, [open, route]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !submitting) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) {
    return null;
  }

  const handleNameChange = (value) => {
    setForm((prev) => ({
      ...prev,
      name: value,
      slug: !isEdit && !slugTouched ? slugify(value) : prev.slug,
    }));
  };

  const buildUpdateDiff = () => {
    const initial = toInitialForm(route);
    const diff = {};

    if (form.name.trim() !== initial.name.trim()) diff.name = form.name.trim();
    if (form.slug.trim().toLowerCase() !== initial.slug.trim().toLowerCase()) {
      diff.slug = form.slug.trim().toLowerCase();
    }
    if (form.targetBaseUrl.trim() !== initial.targetBaseUrl.trim()) {
      diff.targetBaseUrl = form.targetBaseUrl.trim();
    }
    if (form.isActive !== initial.isActive) diff.isActive = form.isActive;
    if (form.stripPrefix !== initial.stripPrefix) diff.stripPrefix = form.stripPrefix;

    const timeoutNum = Number(form.timeoutMs);
    if (timeoutNum !== initial.timeoutMs) diff.timeoutMs = timeoutNum;

    const rlDiff = {};
    if (form.rateLimit.enabled !== initial.rateLimit.enabled) {
      rlDiff.enabled = form.rateLimit.enabled;
    }
    if (Number(form.rateLimit.capacity) !== initial.rateLimit.capacity) {
      rlDiff.capacity = Number(form.rateLimit.capacity);
    }
    if (Number(form.rateLimit.refillPerSec) !== initial.rateLimit.refillPerSec) {
      rlDiff.refillPerSec = Number(form.rateLimit.refillPerSec);
    }
    if (Object.keys(rlDiff).length > 0) {
      diff.rateLimit = rlDiff;
    }

    const cbDiff = {};
    if (form.circuitBreaker.enabled !== initial.circuitBreaker.enabled) {
      cbDiff.enabled = form.circuitBreaker.enabled;
    }
    if (Number(form.circuitBreaker.failureThreshold) !== initial.circuitBreaker.failureThreshold) {
      cbDiff.failureThreshold = Number(form.circuitBreaker.failureThreshold);
    }
    if (Number(form.circuitBreaker.cooldownMs) !== initial.circuitBreaker.cooldownMs) {
      cbDiff.cooldownMs = Number(form.circuitBreaker.cooldownMs);
    }
    if (Number(form.circuitBreaker.halfOpenMaxProbes) !== initial.circuitBreaker.halfOpenMaxProbes) {
      cbDiff.halfOpenMaxProbes = Number(form.circuitBreaker.halfOpenMaxProbes);
    }
    if (Object.keys(cbDiff).length > 0) {
      diff.circuitBreaker = cbDiff;
    }

    return diff;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");
    setFieldErrors({});

    if (isEdit) {
      const diff = buildUpdateDiff();
      if (Object.keys(diff).length === 0) {
        setFormError("No changes detected to save.");
        return;
      }

      setSubmitting(true);
      try {
        const res = await updateRoute(route._id, diff);
        onToast?.("success", `Updated route /gateway/${res.data.slug}`);
        onSaved?.(res.data);
      } catch (err) {
        handleApiError(err);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const payload = {
      name: form.name.trim(),
      slug: form.slug.trim().toLowerCase(),
      targetBaseUrl: form.targetBaseUrl.trim(),
      isActive: form.isActive,
      stripPrefix: form.stripPrefix,
      timeoutMs: Number(form.timeoutMs),
      rateLimit: {
        enabled: form.rateLimit.enabled,
        capacity: Number(form.rateLimit.capacity),
        refillPerSec: Number(form.rateLimit.refillPerSec),
      },
      circuitBreaker: {
        enabled: form.circuitBreaker.enabled,
        failureThreshold: Number(form.circuitBreaker.failureThreshold),
        cooldownMs: Number(form.circuitBreaker.cooldownMs),
        halfOpenMaxProbes: Number(form.circuitBreaker.halfOpenMaxProbes),
      },
    };

    setSubmitting(true);
    try {
      const res = await createRoute(payload);
      onToast?.("success", `Created route /gateway/${res.data.slug}`);
      onSaved?.(res.data);
    } catch (err) {
      handleApiError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleApiError = (err) => {
    setFormError(err.message || "Failed to save route");
    const mapped = {};
    if (Array.isArray(err.errors)) {
      for (const item of err.errors) {
        if (item.path) {
          mapped[item.path] = item.message;
        }
      }
    }
    if (err.code === "SSRF_BLOCKED" && !mapped.targetBaseUrl) {
      mapped.targetBaseUrl = err.message;
    }
    setFieldErrors(mapped);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="route-modal-title"
      onClick={() => {
        if (!submitting) onClose?.();
      }}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="route-modal-title" className="modal-title">
            {isEdit ? `Edit Route — /gateway/${route.slug}` : "Create Gateway Route"}
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close modal"
            disabled={submitting}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div className="modal-body">
            {formError && (
              <div className="banner banner-error" role="alert">
                <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <AlertCircle size={15} />
                  <span>{formError}</span>
                </span>
              </div>
            )}

            <div className="form-grid">
              <div className="form-field">
                <label className="form-label" htmlFor="route-name">Name</label>
                <input
                  id="route-name"
                  className="input"
                  value={form.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Orders Service"
                  required
                />
                {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="route-slug">Slug (/gateway/:slug)</label>
                <input
                  id="route-slug"
                  className="input input-mono"
                  value={form.slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setForm((prev) => ({ ...prev, slug: e.target.value }));
                  }}
                  placeholder="orders-service"
                  required
                />
                {fieldErrors.slug && <span className="field-error">{fieldErrors.slug}</span>}
              </div>

              <div className="form-field full">
                <label className="form-label" htmlFor="route-target">Target Base URL</label>
                <input
                  id="route-target"
                  className="input input-mono"
                  value={form.targetBaseUrl}
                  onChange={(e) => setForm((prev) => ({ ...prev, targetBaseUrl: e.target.value }))}
                  placeholder="http://127.0.0.1:5000/mock/echo"
                  required
                />
                <div className="chip-row" style={{ marginTop: "4px" }}>
                  <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>Quick fill:</span>
                  {MOCK_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      className="chip-btn"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, targetBaseUrl: chip.url }))
                      }
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                {fieldErrors.targetBaseUrl && (
                  <span className="field-error">{fieldErrors.targetBaseUrl}</span>
                )}
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="route-timeout">Timeout (ms)</label>
                <input
                  id="route-timeout"
                  type="number"
                  step="1"
                  min="200"
                  max="30000"
                  className="input input-mono"
                  value={form.timeoutMs}
                  onChange={(e) => setForm((prev) => ({ ...prev, timeoutMs: e.target.value }))}
                />
                {fieldErrors.timeoutMs && <span className="field-error">{fieldErrors.timeoutMs}</span>}
              </div>

              <div className="form-field" style={{ justifyContent: "flex-end", gap: "10px" }}>
                <label className="toggle-switch">
                  <span
                    className={`toggle-track ${form.isActive ? "on" : ""}`}
                    onClick={() => setForm((prev) => ({ ...prev, isActive: !prev.isActive }))}
                  >
                    <span className="toggle-thumb" />
                  </span>
                  <span>Route Active</span>
                </label>

                <label className="toggle-switch">
                  <span
                    className={`toggle-track ${form.stripPrefix ? "on" : ""}`}
                    onClick={() => setForm((prev) => ({ ...prev, stripPrefix: !prev.stripPrefix }))}
                  >
                    <span className="toggle-thumb" />
                  </span>
                  <span>Strip /gateway/:slug Prefix</span>
                </label>
              </div>
            </div>

            <div className="form-section">
              <div className="form-section-header">
                <span>Token-Bucket Rate Limiter</span>
                <label className="toggle-switch">
                  <span
                    className={`toggle-track ${form.rateLimit.enabled ? "on" : ""}`}
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        rateLimit: { ...prev.rateLimit, enabled: !prev.rateLimit.enabled },
                      }))
                    }
                  >
                    <span className="toggle-thumb" />
                  </span>
                  <span style={{ fontSize: "12px", fontWeight: 500 }}>
                    {form.rateLimit.enabled ? "Enabled" : "Disabled"}
                  </span>
                </label>
              </div>
              <div className="form-grid">
                <div className="form-field">
                  <label className="form-label" htmlFor="rl-cap">Capacity (burst tokens)</label>
                  <input
                    id="rl-cap"
                    type="number"
                    step="1"
                    min="1"
                    max="10000"
                    className="input input-mono"
                    value={form.rateLimit.capacity}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        rateLimit: { ...prev.rateLimit, capacity: e.target.value },
                      }))
                    }
                  />
                  {fieldErrors["rateLimit.capacity"] && (
                    <span className="field-error">{fieldErrors["rateLimit.capacity"]}</span>
                  )}
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="rl-refill">Refill Rate (tokens/sec)</label>
                  <input
                    id="rl-refill"
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="1000"
                    className="input input-mono"
                    value={form.rateLimit.refillPerSec}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        rateLimit: { ...prev.rateLimit, refillPerSec: e.target.value },
                      }))
                    }
                  />
                  {fieldErrors["rateLimit.refillPerSec"] && (
                    <span className="field-error">{fieldErrors["rateLimit.refillPerSec"]}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="form-section">
              <div className="form-section-header">
                <span>Circuit Breaker</span>
                <label className="toggle-switch">
                  <span
                    className={`toggle-track ${form.circuitBreaker.enabled ? "on" : ""}`}
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        circuitBreaker: {
                          ...prev.circuitBreaker,
                          enabled: !prev.circuitBreaker.enabled,
                        },
                      }))
                    }
                  >
                    <span className="toggle-thumb" />
                  </span>
                  <span style={{ fontSize: "12px", fontWeight: 500 }}>
                    {form.circuitBreaker.enabled ? "Enabled" : "Disabled"}
                  </span>
                </label>
              </div>
              <div className="form-grid-3">
                <div className="form-field">
                  <label className="form-label" htmlFor="cb-thresh">Failure Threshold</label>
                  <input
                    id="cb-thresh"
                    type="number"
                    step="1"
                    min="1"
                    max="100"
                    className="input input-mono"
                    value={form.circuitBreaker.failureThreshold}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        circuitBreaker: {
                          ...prev.circuitBreaker,
                          failureThreshold: e.target.value,
                        },
                      }))
                    }
                  />
                  {fieldErrors["circuitBreaker.failureThreshold"] && (
                    <span className="field-error">
                      {fieldErrors["circuitBreaker.failureThreshold"]}
                    </span>
                  )}
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="cb-cooldown">Cooldown (ms)</label>
                  <input
                    id="cb-cooldown"
                    type="number"
                    step="1"
                    min="1000"
                    max="300000"
                    className="input input-mono"
                    value={form.circuitBreaker.cooldownMs}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        circuitBreaker: {
                          ...prev.circuitBreaker,
                          cooldownMs: e.target.value,
                        },
                      }))
                    }
                  />
                  {fieldErrors["circuitBreaker.cooldownMs"] && (
                    <span className="field-error">
                      {fieldErrors["circuitBreaker.cooldownMs"]}
                    </span>
                  )}
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="cb-probes">Half-Open Probes</label>
                  <input
                    id="cb-probes"
                    type="number"
                    step="1"
                    min="1"
                    max="5"
                    className="input input-mono"
                    value={form.circuitBreaker.halfOpenMaxProbes}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        circuitBreaker: {
                          ...prev.circuitBreaker,
                          halfOpenMaxProbes: e.target.value,
                        },
                      }))
                    }
                  />
                  {fieldErrors["circuitBreaker.halfOpenMaxProbes"] && (
                    <span className="field-error">
                      {fieldErrors["circuitBreaker.halfOpenMaxProbes"]}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Saving..." : isEdit ? "Save Changes" : "Create Route"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
