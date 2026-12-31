import { useState, useCallback, useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchCompare, type ServerSummary } from "../api/client";
import { serverLabel } from "../utils/format";
import { type ChartRange, type SeriesKey, formatChartTick } from "../utils/charts";
import { usePolling } from "../usePolling";
import { RangeSelect, decimal } from "./Controls";
import { lineColor } from "./ServerCard";

const metrics = { cpu_percent: "CPU", ram_percent: "RAM", disk_percent: "Disk", load_1: "Belastning" };
const periods = { "1h": 15, "6h": 30, "24h": 120, "7d": 900, "30d": 3600 };

export default function Trend({ servers, full = false }: { servers: ServerSummary[]; full?: boolean }) {
  const [range, setRange] = useState<ChartRange>(full ? "24h" : "1h");
  const [metric, setMetric] = useState<SeriesKey>("cpu_percent");
  const ids = servers.map((s) => s.id).join(",");
  const { data, error, refresh } = usePolling(
    useCallback(() => fetchCompare(ids.split(","), range), [ids, range]),
    range === "1h" ? 30000 : 90000,
  );
  const rows = useMemo(() => {
    const map = new Map<number, Record<string, number | null>>();
    if (!data || data.range !== range) return [];
    const size = periods[range] * 1000;
    const add = (ts: number, id: string, n: number | null) => {
      const row = map.get(ts) ?? { ts };
      row[id] = n;
      map.set(ts, row);
    };
    for (const s of data.series) {
      let last: number | undefined;
      for (const p of s.points) {
        const ts = Math.floor(Date.parse(p.collected_at) / size) * size;
        if (last !== undefined && ts - last > Math.max(45000, size * 1.5))
          add(last + size, s.server_id, null);
        add(ts, s.server_id, p[metric]);
        last = ts;
      }
    }
    const keys = [...map.keys()].sort((a, b) => a - b);
    // Expand onto a shared time grid. Explicit nulls preserve gaps in each series.
    if (!keys.length) return [];
    const grid: Record<string, number | null>[] = [];
    for (let t = keys[0]; t <= keys[keys.length - 1]; t += size) grid.push(map.get(t) ?? { ts: t });
    return grid;
  }, [data, metric, range]);
  const unit = metric === "load_1" ? "" : " %";
  return (
    <section className="panel trend">
      <div className="split trend-head">
        <h2>Ressourceforbrug</h2>
        <RangeSelect value={range} onChange={setRange} />
      </div>
      <div className="split trend-actions">
        <div className="legend">
          {servers.map((s) => (
            <span key={s.id}>
              <i style={{ background: lineColor(s.id) }} />
              {serverLabel(s)}
            </span>
          ))}
        </div>
        <select
          aria-label="Vis måling"
          value={metric}
          onChange={(e) => setMetric(e.target.value as SeriesKey)}
        >
          {Object.entries(metrics).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <button className="quiet bad" onClick={refresh}>
          Historikken kunne ikke opdateres · Prøv igen
        </button>
      )}
      {rows.length ? (
        <div className="plot" role="img" aria-label={metrics[metric] + " over tid"}>
          <ResponsiveContainer width="100%" height={full ? 350 : 214}>
            <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" vertical={false} />
              <XAxis
                dataKey="ts"
                tickFormatter={(ts) => formatChartTick(new Date(ts).toISOString(), range)}
                minTickGap={30}
                tickMargin={10}
                tick={{ fontSize: 11, fill: "var(--muted)" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                width={47}
                unit={unit}
                domain={[
                  0,
                  metric === "load_1"
                    ? "auto"
                    : (v: number) => Math.min(100, Math.max(10, Math.ceil(v / 10) * 10)),
                ]}
                tick={{ fontSize: 11, fill: "var(--muted)" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  background: "var(--surface)",
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  boxShadow: "var(--shadow)",
                }}
                labelFormatter={(t) => new Date(Number(t)).toLocaleString("da-DK")}
                formatter={(v: number, name: string) => [decimal(v) + unit, name]}
              />
              {servers.map((s) => (
                <Line
                  key={s.id}
                  dataKey={s.id}
                  type="linear"
                  name={serverLabel(s)}
                  stroke={lineColor(s.id)}
                  strokeWidth={2}
                  dot={rows.length < 4 ? { r: 3 } : false}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        !error && <div className="empty">{data ? "Ingen målinger i perioden" : "Henter historik…"}</div>
      )}
    </section>
  );
}
