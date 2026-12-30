import React, { useCallback, useEffect, useRef, useState } from "react";
import { getHealth, getRoutes } from "./api/client";
import Sidebar from "./components/Sidebar";
import TopBar from "./components/TopBar";
import Toast from "./components/Toast";
import OverviewPage from "./pages/OverviewPage";
import RoutesPage from "./pages/RoutesPage";
import TrafficLogsPage from "./pages/TrafficLogsPage";
import ChaosLabPage from "./pages/ChaosLabPage";

const TAB_META = {
  overview: {
    title: "Gateway Overview",
    subtitle: "Real-time traffic, latency percentiles, and resilience enforcement",
  },
  routes: {
    title: "Routes & Guardrails",
    subtitle: "Manage upstream targets, rate limits, and circuit breaker policies",
  },
  logs: {
    title: "Traffic Logs",
    subtitle: "Inspect captured gateway requests and replay traffic",
  },
  chaos: {
    title: "Chaos Lab",
    subtitle: "Simulate bursts, upstream failures, and latency spikes",
  },
};

export default function App() {
  const [activeTab, setActiveTab] = useState("overview");
  const [windowKey, setWindowKey] = useState("1h");
  const [routeSlug, setRouteSlug] = useState("");
  const [logsFilterSlug, setLogsFilterSlug] = useState("");
  const [chaosSlug, setChaosSlug] = useState("");
  const [routes, setRoutes] = useState([]);
  const [refreshIntervalMs, setRefreshIntervalMs] = useState(15000);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);
  const [health, setHealth] = useState({
    online: false,
    dbState: "connecting",
    uptimeSeconds: 0,
  });

  const addToast = useCallback((type, message) => {
    toastIdRef.current += 1;
    const id = toastIdRef.current;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const navigate = useCallback((tab, options = {}) => {
    if (tab === "logs" && options.routeSlug !== undefined) {
      setLogsFilterSlug(options.routeSlug);
    }
    if (tab === "chaos" && options.routeSlug !== undefined) {
      setChaosSlug(options.routeSlug);
    }
    if (tab === "overview" && options.routeSlug !== undefined) {
      setRouteSlug(options.routeSlug);
    }
    setActiveTab(tab);
  }, []);

  useEffect(() => {
    let active = true;

    const pollHealth = async () => {
      try {
        const res = await getHealth();
        if (!active) return;
        setHealth({
          online: true,
          dbState: res?.dbState || "connected",
          uptimeSeconds: res?.uptimeSeconds || 0,
        });
      } catch {
        if (!active) return;
        setHealth((prev) => ({
          ...prev,
          online: false,
          dbState: "unreachable",
        }));
      }
    };

    pollHealth();
    const timer = setInterval(pollHealth, 10000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;
    getRoutes()
      .then((res) => {
        if (active && Array.isArray(res?.data)) {
          setRoutes(res.data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleRoutesLoaded = useCallback((loadedRoutes) => {
    setRoutes(loadedRoutes);
  }, []);

  const handleManualRefresh = useCallback(() => {
    setRefreshSignal((prev) => prev + 1);
  }, []);

  const meta = TAB_META[activeTab] || TAB_META.overview;

  return (
    <div className="app-shell">
      <Sidebar activeTab={activeTab} onSelectTab={(tab) => navigate(tab)} health={health} />
      <main className="main-area">
        <TopBar
          title={meta.title}
          subtitle={meta.subtitle}
          showOverviewControls={activeTab === "overview"}
          windowKey={windowKey}
          onWindowChange={setWindowKey}
          routeSlug={routeSlug}
          onRouteSlugChange={setRouteSlug}
          routes={routes}
          refreshIntervalMs={refreshIntervalMs}
          onRefreshIntervalChange={setRefreshIntervalMs}
          onManualRefresh={handleManualRefresh}
          isRefreshing={isRefreshing}
        />

        {activeTab === "overview" && (
          <OverviewPage
            windowKey={windowKey}
            routeSlug={routeSlug}
            onSelectRouteSlug={setRouteSlug}
            refreshIntervalMs={refreshIntervalMs}
            refreshSignal={refreshSignal}
            onRoutesLoaded={handleRoutesLoaded}
            onRefreshingChange={setIsRefreshing}
            onNavigate={navigate}
          />
        )}

        {activeTab === "routes" && (
          <RoutesPage
            onNavigate={navigate}
            onRoutesChanged={handleRoutesLoaded}
            onToast={addToast}
          />
        )}

        {activeTab === "logs" && (
          <TrafficLogsPage
            routes={routes}
            initialRouteSlug={logsFilterSlug}
            onToast={addToast}
          />
        )}

        {activeTab === "chaos" && (
          <ChaosLabPage
            routes={routes}
            initialRouteSlug={chaosSlug}
            onNavigate={navigate}
            onToast={addToast}
          />
        )}
      </main>

      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
