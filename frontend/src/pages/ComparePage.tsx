import { useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchCompare, fetchServers, type ServerSummary } from "../api/client";
import { serverLabel } from "../utils/format";

const COLORS = ["#7dcea0", "#f0c674", "#7eb6ff", "#e57373"];
const RANGES = ["1h", "6h", "24h", "7d", "30d"] as const;

export default function ComparePage() {
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [range, setRange] = useState<(typeof RANGES)[number]>("24h");
  const [metric, setMetric] = useState<"cpu_percent" | "ram_percent">("cpu_percent");
  const [chartRows, setChartRows] = useState<Record<string, string | number>[]>([]);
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
        const byTime = new Map<string, Record<string, string | number>>();
        data.series.forEach((series, idx) => {
          const key = `s${idx}`;
          for (const p of series.points) {
            const t = new Date(p.collected_at).toISOString();
            const row = byTime.get(t) || { t: new Date(p.collected_at).toLocaleString("da-DK") };
            row[key] = metric === "cpu_percent" ? p.cpu_percent : p.ram_percent;
            byTime.set(t, row);
          }
        });
        setChartRows(
          [...byTime.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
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
        <h1>Sammenlign</h1>
        <p className="muted">Vælg 2–4 servere og overlay CPU/RAM</p>
      </div>
      {error && <p className="error">{error}</p>}

      <div className="compare-controls">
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
        <div className="range-tabs">
          {RANGES.map((r) => (
            <button key={r} type="button" className={r === range ? "active" : ""} onClick={() => setRange(r)}>
              {r}
            </button>
          ))}
        </div>
        <div className="range-tabs">
          <button type="button" className={metric === "cpu_percent" ? "active" : ""} onClick={() => setMetric("cpu_percent")}>
            CPU
          </button>
          <button type="button" className={metric === "ram_percent" ? "active" : ""} onClick={() => setMetric("ram_percent")}>
            RAM
          </button>
        </div>
      </div>

      <div className="chart-panel">
        <div className="chart-wrap">
          {chartRows.length === 0 ? (
            <p className="muted">Vælg servere for at se graf</p>
          ) : (
            <ResponsiveContainer width="100%" height={320}>
              <LineChart data={chartRows}>
                <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="t" stroke="#9aa4b2" minTickGap={40} />
                <YAxis domain={[0, 100]} stroke="#9aa4b2" unit="%" />
                <Tooltip
                  contentStyle={{
                    background: "#152018",
                    border: "1px solid #2a3b30",
                    borderRadius: 8,
                  }}
                />
                <Legend />
                {labels.map((l) => (
                  <Line
                    key={l.key}
                    type="monotone"
                    dataKey={l.key}
                    name={l.name}
                    stroke={l.color}
                    dot={false}
                    strokeWidth={2}
                    connectNulls
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </section>
  );
}
