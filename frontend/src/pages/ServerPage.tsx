import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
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
import {
  fetchHistory,
  fetchServer,
  type HistoryPoint,
  type ServerSummary,
} from "../api/client";
import Meter from "../components/Meter";
import { formatBytes, formatCpuPower, formatUptime, serverLabel } from "../utils/format";

const POLL_MS = 5000;
const RANGES = ["1h", "6h", "24h", "7d"] as const;

export default function ServerPage() {
  const { id = "" } = useParams();
  const [server, setServer] = useState<ServerSummary | null>(null);
  const [points, setPoints] = useState<HistoryPoint[]>([]);
  const [range, setRange] = useState<(typeof RANGES)[number]>("1h");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [detail, history] = await Promise.all([
          fetchServer(id),
          fetchHistory(id, range),
        ]);
        if (!cancelled) {
          setServer(detail);
          setPoints(history.points);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Kunne ikke hente server");
        }
      }
    }

    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [id, range]);

  const chartData = points.map((p) => ({
    ...p,
    t: new Date(p.collected_at).toLocaleTimeString("da-DK", {
      hour: "2-digit",
      minute: "2-digit",
    }),
  }));

  const latest = server?.latest;
  const hw = server?.hardware;
  const cpuPower = formatCpuPower(hw);

  return (
    <section className="page">
      <Link className="back" to="/">
        ← Alle servere
      </Link>
      {error && <p className="error">{error}</p>}
      {server && (
        <>
          <div className="page-intro detail-intro">
            <div>
              <div className="title-row">
                <span className={`status-dot ${server.online ? "on" : "off"}`} />
                <h1>{serverLabel(server)}</h1>
              </div>
              <p className="muted mono">{server.id} · {server.hostname}</p>
              {hw?.cpu_model && <p className="hw-model">{hw.cpu_model}</p>}
              {(cpuPower || hw?.os_name) && (
                <p className="hw-meta muted">
                  {[cpuPower, hw?.os_name].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
            {latest && (
              <p className="uptime-lg">Uptime {formatUptime(latest.uptime_seconds)}</p>
            )}
          </div>

          {latest && (
            <div className="detail-meters">
              <Meter
                label="CPU"
                value={latest.cpu_percent}
                detail={cpuPower ?? undefined}
              />
              <Meter
                label="RAM"
                value={latest.ram_percent}
                detail={`${formatBytes(latest.ram_used_bytes)} / ${formatBytes(latest.ram_total_bytes)}`}
              />
              <Meter
                label="Disk"
                value={latest.disk_percent}
                detail={`${formatBytes(latest.disk_used_bytes)} / ${formatBytes(latest.disk_total_bytes)}`}
              />
              <div className="stat-block">
                <span className="muted">Kapacitet</span>
                <p className="mono">
                  {[
                    hw?.ram_total_bytes ? `${formatBytes(hw.ram_total_bytes)} RAM` : null,
                    hw?.disk_total_bytes ? `${formatBytes(hw.disk_total_bytes)} disk` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </p>
              </div>
              <div className="stat-block">
                <span className="muted">Load</span>
                <p className="mono">
                  {latest.load_1.toFixed(2)} / {latest.load_5.toFixed(2)} /{" "}
                  {latest.load_15.toFixed(2)}
                </p>
              </div>
              <div className="stat-block">
                <span className="muted">Net RX / TX</span>
                <p className="mono">
                  {formatBytes(latest.net_rx_bytes)} / {formatBytes(latest.net_tx_bytes)}
                </p>
              </div>
            </div>
          )}

          <div className="chart-panel">
            <div className="chart-head">
              <h2>Historik</h2>
              <div className="range-tabs">
                {RANGES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={r === range ? "active" : ""}
                    onClick={() => setRange(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div className="chart-wrap">
              {chartData.length === 0 ? (
                <p className="muted">Ingen historik i perioden</p>
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={chartData}>
                    <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="t" stroke="#9aa4b2" minTickGap={32} />
                    <YAxis domain={[0, 100]} stroke="#9aa4b2" unit="%" />
                    <Tooltip
                      contentStyle={{
                        background: "#152018",
                        border: "1px solid #2a3b30",
                        borderRadius: 8,
                      }}
                    />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="cpu_percent"
                      name="CPU"
                      stroke="#7dcea0"
                      dot={false}
                      strokeWidth={2}
                    />
                    <Line
                      type="monotone"
                      dataKey="ram_percent"
                      name="RAM"
                      stroke="#f0c674"
                      dot={false}
                      strokeWidth={2}
                    />
                    <Line
                      type="monotone"
                      dataKey="disk_percent"
                      name="Disk"
                      stroke="#7eb6ff"
                      dot={false}
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
