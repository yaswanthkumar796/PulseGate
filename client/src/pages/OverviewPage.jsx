import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Info, Zap } from "lucide-react";
import { getOverviewMetrics } from "../api/client";
import KpiGrid from "../components/KpiGrid";
import ChartsSection from "../components/ChartsSection";
import RouteHealthTable from "../components/RouteHealthTable";

export default function OverviewPage({
  windowKey,
  routeSlug,
  onSelectRouteSlug,
  refreshIntervalMs,
  refreshSignal,
  onRoutesLoaded,
  onRefreshingChange,
  onNavigate,
}) {
  const [overview, setOverview] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const inFlightRef = useRef(false);
  const abortRef = useRef(null);

  const fetchOverview = useCallback(
    async ({ force = false } = {}) => {
      if (inFlightRef.current && !force) {
        return;
      }

      if (abortRef.current) {
        abortRef.current.abort();
      }

      const controller = new AbortController();
      abortRef.current = controller;
      inFlightRef.current = true;
      onRefreshingChange?.(true);

      try {
        const res = await getOverviewMetrics(
          { window: windowKey, routeSlug },
          { signal: controller.signal }
        );
        const data = res?.data || null;
        setOverview(data);
        setErrorMsg("");
        if (data?.routes && !routeSlug) {
          onRoutesLoaded?.(data.routes);
        }
      } catch (err) {
        if (err.code !== "REQUEST_ABORTED") {
          setErrorMsg(err.message || "Unable to load gateway overview metrics");
        }
      } finally {
        if (abortRef.current === controller) {
          inFlightRef.current = false;
          setIsLoading(false);
          onRefreshingChange?.(false);
        }
      }
    },
    [windowKey, routeSlug, onRoutesLoaded, onRefreshingChange]
  );

  useEffect(() => {
    fetchOverview({ force: true });
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [fetchOverview, refreshSignal]);

  useEffect(() => {
    if (!refreshIntervalMs || refreshIntervalMs <= 0) {
      return undefined;
    }

    const id = setInterval(() => {
      fetchOverview();
    }, refreshIntervalMs);

    return () => clearInterval(id);
  }, [fetchOverview, refreshIntervalMs]);

  if (isLoading && !overview) {
    return (
      <div className="content-container">
        <div className="kpi-grid">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="skeleton" style={{ height: "112px" }} />
          ))}
        </div>
        <div className="charts-grid">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="skeleton" style={{ height: "310px" }} />
          ))}
        </div>
      </div>
    );
  }

  const totalRequests = overview?.summary?.totalRequests ?? 0;

  return (
    <div className="content-container">
      {errorMsg && (
        <div className="banner banner-error" role="alert">
          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </span>
        </div>
      )}

      {overview && totalRequests === 0 && !errorMsg && (
        <div className="banner banner-info">
          <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <Info size={16} />
            <span>
              No requests recorded in the <strong className="mono">{windowKey}</strong> window
              {routeSlug ? (
                <>
                  {" "}for <strong className="mono">/gateway/{routeSlug}</strong>
                </>
              ) : null}
              . Switch time windows or send traffic in Chaos Lab.
            </span>
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onNavigate?.("chaos", { routeSlug })}
          >
            <Zap size={13} />
            <span>Launch Chaos Lab</span>
          </button>
        </div>
      )}

      <KpiGrid summary={overview?.summary} logBatcher={overview?.logBatcher} />

      <ChartsSection
        timeSeries={overview?.timeSeries}
        byDecision={overview?.byDecision}
        byStatusClass={overview?.byStatusClass}
        windowKey={windowKey}
      />

      <RouteHealthTable
        routes={overview?.routes}
        byRoute={overview?.byRoute}
        selectedRouteSlug={routeSlug}
        onSelectRouteSlug={onSelectRouteSlug}
      />
    </div>
  );
}
