import { useState, useCallback, useMemo } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchCompare, type ServerSummary } from "../api/client";
import { isWindows, serverLabel } from "../utils/format";
import { type ChartRange, type SeriesKey, formatChartTick } from "../utils/charts";
import { usePolling } from "../usePolling";
import { RangeSelect, decimal } from "./Controls";
import { lineColor } from "./ServerCard";

const metrics = { cpu_percent: "CPU", ram_percent: "RAM", disk_percent: "Disk", load_1: "Belastning" };
// Two agent intervals per short bucket tolerate scheduling jitter without interpolating data.
const periods = { "1h": 30, "6h": 30, "24h": 120, "7d": 900, "30d": 3600 };

export default function Trend({ servers, full = false }: { servers: ServerSummary[]; full?: boolean }) {
  const [range, setRange] = useState<ChartRange>(full ? "24h" : "1h");
  const [requested, setMetric] = useState<SeriesKey>("cpu_percent");
  const supportsLoad = servers.some(s => !isWindows(s));
  const metric = requested === "load_1" && !supportsLoad ? "cpu_percent" : requested;
  const visible = metric === "load_1" ? servers.filter(s => !isWindows(s)) : servers;
  const ids = visible.map((s) => s.id).join(",");
  const { data, error, refresh } = usePolling(
    useCallback(() => ids ? fetchCompare(ids.split(","), range) : Promise.resolve({ range, series: [] }), [ids, range]),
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
      if (!ids.split(",").includes(s.server_id)) continue;
      for (const p of s.points) {
        const ts = Math.floor(Date.parse(p.collected_at) / size) * size;
        add(ts, s.server_id, p[metric]);
      }
    }
    const keys = [...map.keys()].sort((a, b) => a - b);
    // Expand onto a shared time grid. Explicit nulls preserve gaps in each series.
    if (!keys.length) return [];
    const grid: Record<string, number | null>[] = [];
    for (let t = keys[0]; t <= keys[keys.length - 1]; t += size) grid.push(map.get(t) ?? { ts: t });
    return grid;
  }, [data, metric, range, ids]);
  const unit = metric === "load_1" ? "" : " %";
  return (
    <section className="panel trend">
      <div className="split trend-head">
        <h2>Ressourceforbrug</h2>
        <RangeSelect value={range} onChange={setRange} />
      </div>
      <div className="split trend-actions">
        <div className="legend">
          {visible.map((s) => (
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
          {Object.entries(metrics).filter(([v]) => v !== "load_1" || supportsLoad).map(([v, label]) => (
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
              {visible.map((s) => (
                <Line
                  key={s.id}
                  dataKey={s.id}
                  type="linear"
                  name={serverLabel(s)}
                  stroke={lineColor(s.id)}
                  strokeWidth={2}
                  dot={rows.filter((row) => row[s.id] != null).length < 4 ? { r: 3 } : false}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        !error && <div className="empty">{!ids ? "Afventer første måling" : data ? "Ingen målinger i perioden" : "Henter historik…"}</div>
      )}
    </section>
  );
}
