import { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchCompare, fetchServers, type ServerSummary } from "../api/client";
import type { ChartRange } from "../utils/charts";
import { downsample, dynamicDomain, formatChartTick } from "../utils/charts";
import { serverLabel } from "../utils/format";

const COLORS = ["#7dcea0", "#f0c674", "#7eb6ff", "#e57373"];
const RANGES: ChartRange[] = ["1h", "6h", "24h", "7d", "30d"];

export default function ComparePage() {
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [range, setRange] = useState<ChartRange>("24h");
  const [metric, setMetric] = useState<"cpu_percent" | "ram_percent">("cpu_percent");
  const [chartRows, setChartRows] = useState<Record<string, number | string>[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchServers()
      .then((data) => {
        setServers(data);
        setSelected(data.slice(0, 2).map((s) => s.id));
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Fejl"));
  }, []);

  useEffect(() => {
    if (selected.length < 1) {
      setChartRows([]);
      return;
    }
    let cancelled = false;
    fetchCompare(selected, range)
      .then((data) => {
        if (cancelled) return;
        const byTime = new Map<number, Record<string, number>>();
        data.series.forEach((series, idx) => {
          const key = `s${idx}`;
          for (const p of downsample(series.points)) {
            const ts = new Date(p.collected_at).getTime();
            const row = byTime.get(ts) || { ts };
            row[key] = metric === "cpu_percent" ? p.cpu_percent : p.ram_percent;
            byTime.set(ts, row);
          }
        });
        setChartRows(
          [...byTime.entries()]
            .sort(([a], [b]) => a - b)
            .map(([, row]) => row),
        );
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Fejl");
      });
    return () => {
      cancelled = true;
    };
  }, [selected, range, metric]);

  const labels = useMemo(() => {
    return selected.map((id, idx) => {
      const s = servers.find((x) => x.id === id);
      return { key: `s${idx}`, name: s ? serverLabel(s) : id, color: COLORS[idx % COLORS.length] };
    });
  }, [selected, servers]);

  const domain = useMemo(() => {
    const values = chartRows.flatMap((row) =>
      labels.map((l) => Number(row[l.key] ?? 0)).filter((n) => Number.isFinite(n)),
    );
    return dynamicDomain(values, 100);
  }, [chartRows, labels]);

  function toggle(id: string) {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  }

  return (
    <section className="page">
      <div className="page-intro">
        <p className="eyebrow">Analyse</p>
        <h1>Sammenlign</h1>
        <p className="muted">Vælg 2–4 servere og overlay CPU/RAM</p>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="compare-controls panel">
        <div className="server-pick">
          {servers.map((s) => (
            <label key={s.id} className={`pick ${selected.includes(s.id) ? "on" : ""}`}>
              <input
                type="checkbox"
                checked={selected.includes(s.id)}
                onChange={() => toggle(s.id)}
              />
              {serverLabel(s)}
            </label>
          ))}
        </div>
        <div className="range-bar compact">
          <div className="range-tabs">
            {RANGES.map((r) => (
              <button key={r} type="button" className={r === range ? "active" : ""} onClick={() => setRange(r)}>
                {r}
              </button>
            ))}
          </div>
          <div className="range-tabs">
            <button
              type="button"
              className={metric === "cpu_percent" ? "active" : ""}
              onClick={() => setMetric("cpu_percent")}
            >
              CPU
            </button>
            <button
              type="button"
              className={metric === "ram_percent" ? "active" : ""}
              onClick={() => setMetric("ram_percent")}
            >
              RAM
            </button>
          </div>
        </div>
      </div>

      <div className="chart-panel elevated">
        <div className="chart-wrap tall">
          {chartRows.length === 0 ? (
            <p className="muted">Vælg servere for at se graf</p>
          ) : (
            <ResponsiveContainer width="100%" height={360}>
              <ComposedChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  {labels.map((l) => (
                    <linearGradient key={l.key} id={`cmp-${l.key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={l.color} stopOpacity={0.28} />
                      <stop offset="100%" stopColor={l.color} stopOpacity={0.02} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  domain={["dataMin", "dataMax"]}
                  stroke="#7f8b97"
                  minTickGap={40}
                  tickFormatter={(v: number) => formatChartTick(new Date(v).toISOString(), range)}
                />
                <YAxis domain={domain} stroke="#7f8b97" unit="%" width={42} />
                <Tooltip
                  contentStyle={{
                    background: "rgba(12, 20, 16, 0.95)",
                    border: "1px solid #2a3b30",
                    borderRadius: 10,
                  }}
                  labelFormatter={(v) => new Date(Number(v)).toLocaleString("da-DK")}
                />
                <Legend />
                {labels.map((l) => (
                  <Area
                    key={l.key}
                    type="monotone"
                    dataKey={l.key}
                    name={l.name}
                    stroke={l.color}
                    fill={`url(#cmp-${l.key})`}
                    dot={false}
                    strokeWidth={2.25}
                    connectNulls
                    isAnimationActive
                  />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </section>
  );
}
