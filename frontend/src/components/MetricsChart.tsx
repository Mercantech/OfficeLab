import { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DowntimeInterval, HistoryPoint } from "../api/client";
import {
  SERIES_META,
  type ChartRange,
  type SeriesKey,
  downsample,
  dynamicDomain,
  formatChartTick,
  seriesStats,
} from "../utils/charts";

type Props = {
  points: HistoryPoint[];
  range: ChartRange;
  downtime?: DowntimeInterval[];
  height?: number;
  defaultSeries?: SeriesKey[];
  title?: string;
};

const DEFAULT_SERIES: SeriesKey[] = ["cpu_percent", "ram_percent", "disk_percent"];

export default function MetricsChart({
  points,
  range,
  downtime = [],
  height = 340,
  defaultSeries = DEFAULT_SERIES,
  title = "Historik",
}: Props) {
  const [active, setActive] = useState<SeriesKey[]>(defaultSeries);

  const data = useMemo(() => {
    return downsample(points).map((p) => ({
      ...p,
      ts: new Date(p.collected_at).getTime(),
    }));
  }, [points]);

  const domain = useMemo(() => {
    const percentKeys = active.filter((k) => SERIES_META[k].maxHint === 100);
    const values = data.flatMap((row) => percentKeys.map((k) => Number(row[k] ?? 0)));
    return dynamicDomain(values, 100);
  }, [active, data]);

  const loadActive = active.includes("load_1");
  const loadDomain = useMemo(() => {
    if (!loadActive) return [0, 1] as [number, number | "auto"];
    const values = data.map((row) => Number(row.load_1 ?? 0));
    return dynamicDomain(values);
  }, [data, loadActive]);

  function toggle(key: SeriesKey) {
    setActive((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  }

  const downtimeBands = useMemo(() => {
    if (!data.length || !downtime.length) return [];
    const first = data[0].ts;
    const last = data[data.length - 1].ts;
    return downtime
      .map((d) => {
        const start = new Date(d.start).getTime();
        const end = d.end ? new Date(d.end).getTime() : Date.now();
        if (end < first || start > last) return null;
        return {
          x1: Math.max(start, first),
          x2: Math.min(end, last),
        };
      })
      .filter(Boolean) as { x1: number; x2: number }[];
  }, [data, downtime]);

  return (
    <div className="chart-panel elevated">
      <div className="chart-head">
        <div>
          <h2>{title}</h2>
          <p className="muted chart-sub">
            {points.length ? `${points.length} samples` : "Ingen data"} · klik serier for at toggle
          </p>
        </div>
        <div className="series-toggles">
          {(Object.keys(SERIES_META) as SeriesKey[]).map((key) => {
            const on = active.includes(key);
            const meta = SERIES_META[key];
            return (
              <button
                key={key}
                type="button"
                className={`series-toggle ${on ? "on" : ""}`}
                style={{ ["--series" as string]: meta.color }}
                onClick={() => toggle(key)}
              >
                {meta.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="stats-row">
        {active.map((key) => {
          const stats = seriesStats(points, key);
          const meta = SERIES_META[key];
          if (!stats) return null;
          return (
            <div key={key} className="stat-mini" style={{ ["--series" as string]: meta.color }}>
              <span className="muted">{meta.label}</span>
              <strong>
                {stats.current.toFixed(key === "load_1" ? 2 : 0)}
                {meta.unit}
              </strong>
              <span className="mono muted">
                avg {stats.avg.toFixed(key === "load_1" ? 2 : 0)}
                {meta.unit} · max {stats.max.toFixed(key === "load_1" ? 2 : 0)}
                {meta.unit}
              </span>
            </div>
          );
        })}
      </div>

      <div className="chart-wrap tall">
        {data.length === 0 ? (
          <p className="muted">Ingen historik i perioden</p>
        ) : (
          <ResponsiveContainer width="100%" height={height}>
            <ComposedChart data={data} margin={{ top: 8, right: loadActive ? 16 : 8, left: 0, bottom: 0 }}>
              <defs>
                {(Object.keys(SERIES_META) as SeriesKey[]).map((key) => (
                  <linearGradient key={key} id={`fill-${key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={SERIES_META[key].color} stopOpacity={0.32} />
                    <stop offset="100%" stopColor={SERIES_META[key].color} stopOpacity={0.02} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis
                dataKey="ts"
                type="number"
                domain={["dataMin", "dataMax"]}
                stroke="#7f8b97"
                minTickGap={28}
                tick={{ fontSize: 12 }}
                tickFormatter={(v: number) => formatChartTick(new Date(v).toISOString(), range)}
              />
              <YAxis
                yAxisId="pct"
                domain={domain}
                stroke="#7f8b97"
                tick={{ fontSize: 12 }}
                width={42}
                unit="%"
              />
              {loadActive && (
                <YAxis
                  yAxisId="load"
                  orientation="right"
                  domain={loadDomain}
                  stroke="#c9a0ff"
                  tick={{ fontSize: 12 }}
                  width={36}
                />
              )}
              <Tooltip
                contentStyle={{
                  background: "rgba(12, 20, 16, 0.95)",
                  border: "1px solid #2a3b30",
                  borderRadius: 10,
                  boxShadow: "0 12px 40px rgba(0,0,0,0.35)",
                }}
                labelFormatter={(v) => new Date(Number(v)).toLocaleString("da-DK")}
                formatter={(value: number, name: string) => {
                  const key = name as SeriesKey;
                  const meta = SERIES_META[key];
                  if (!meta) return [value, name];
                  const digits = key === "load_1" ? 2 : 1;
                  return [`${Number(value).toFixed(digits)}${meta.unit}`, meta.label];
                }}
              />
              <Legend
                formatter={(value) => SERIES_META[value as SeriesKey]?.label ?? value}
              />
              {downtimeBands.map((b, i) => (
                <ReferenceArea
                  key={`${b.x1}-${i}`}
                  yAxisId="pct"
                  x1={b.x1}
                  x2={b.x2}
                  fill="rgba(229, 115, 115, 0.14)"
                  strokeOpacity={0}
                />
              ))}
              {active.map((key) => {
                const meta = SERIES_META[key];
                const yAxisId = key === "load_1" ? "load" : "pct";
                return (
                  <Area
                    key={key}
                    yAxisId={yAxisId}
                    type="monotone"
                    dataKey={key}
                    name={key}
                    stroke={meta.color}
                    fill={`url(#fill-${key})`}
                    strokeWidth={2.25}
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                    isAnimationActive
                    animationDuration={550}
                  />
                );
              })}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {downtime.length > 0 && (
        <div className="downtime">
          <h3>Downtime i perioden</h3>
          <ul>
            {downtime.map((d, i) => (
              <li key={`${d.start}-${i}`} className="mono muted">
                {new Date(d.start).toLocaleString("da-DK")}
                {" → "}
                {d.end ? new Date(d.end).toLocaleString("da-DK") : "nu"}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
