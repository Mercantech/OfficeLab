import type { HistoryPoint } from "../api/client";

export type ChartRange = "1h" | "6h" | "24h" | "7d" | "30d";

export type SeriesKey = "cpu_percent" | "ram_percent" | "disk_percent" | "load_1";

export const SERIES_META: Record<
  SeriesKey,
  { label: string; color: string; unit: string; maxHint?: number }
> = {
  cpu_percent: { label: "CPU", color: "var(--accent)", unit: "%", maxHint: 100 },
  ram_percent: { label: "RAM", color: "var(--violet)", unit: "%", maxHint: 100 },
  disk_percent: { label: "Disk", color: "var(--teal)", unit: "%", maxHint: 100 },
  load_1: { label: "Belastning", color: "var(--warn)", unit: "" },
};

export function downsample<T>(points: T[], maxPoints = 180): T[] {
  if (points.length <= maxPoints) return points;

  const out: T[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(points[Math.min(points.length - 1, Math.round(i * (points.length - 1) / (maxPoints - 1)))]);
  }
  return out;
}

export function formatChartTick(iso: string, range: ChartRange): string {
  const d = new Date(iso);
  if (range === "1h" || range === "6h") {
    return d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
  }
  if (range === "24h") {
    return d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString("da-DK", { day: "2-digit", month: "short" });
}

export function seriesStats(points: HistoryPoint[], key: SeriesKey) {
  if (!points.length) return null;
  const values = points.map((p) => p[key]);
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    current: values[values.length - 1],
    avg: sum / values.length,
    max: Math.max(...values),
    min: Math.min(...values),
  };
}

export function dynamicDomain(values: number[], hardMax?: number): [number, number | "auto"] {
  if (!values.length) return [0, hardMax ?? 100];
  const max = Math.max(...values, 0);
  if (hardMax != null) {
    // Keep percent charts readable; zoom when quiet
    if (max < 25) return [0, 40];
    if (max < 50) return [0, 70];
    return [0, hardMax];
  }
  const padded = max * 1.15 || 1;
  return [0, Math.ceil(padded * 10) / 10];
}

export function toneForPercent(value: number): "ok" | "warm" | "hot" {
  if (value >= 90) return "hot";
  if (value >= 75) return "warm";
  return "ok";
}
