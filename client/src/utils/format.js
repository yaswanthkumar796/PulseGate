export function formatNumber(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "0";
  }
  return new Intl.NumberFormat("en-US").format(Number(value));
}

export function formatMs(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "0 ms";
  }
  if (num >= 1000) {
    return `${(num / 1000).toFixed(2)} s`;
  }
  return `${num.toFixed(1)} ms`;
}

export function formatPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "0.0%";
  }
  return `${num.toFixed(1)}%`;
}

export function formatRps(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "0.000 req/s";
  }
  return `${num.toFixed(3)} req/s`;
}

export function formatUptime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

export function formatBucketTime(isoTimestamp, windowKey = "1h") {
  if (!isoTimestamp) return "";
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return "";

  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");

  if (windowKey === "7d") {
    const month = date.toLocaleString("en-US", { month: "short" });
    return `${month} ${date.getDate()} ${hh}:${mm}`;
  }

  return `${hh}:${mm}`;
}
