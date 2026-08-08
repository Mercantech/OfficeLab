import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  fetchHistory,
  fetchServer,
  type DowntimeInterval,
  type HistoryPoint,
  type ServerSummary,
} from "../api/client";
import Meter from "../components/Meter";
import MetricsChart from "../components/MetricsChart";
import type { ChartRange } from "../utils/charts";
import { formatBytes, formatCpuPower, formatUptime, serverLabel } from "../utils/format";

const POLL_MS = 5000;
const RANGES: ChartRange[] = ["1h", "6h", "24h", "7d", "30d"];

export default function ServerPage() {
  const { id = "" } = useParams();
  const [server, setServer] = useState<ServerSummary | null>(null);
  const [points, setPoints] = useState<HistoryPoint[]>([]);
  const [downtime, setDowntime] = useState<DowntimeInterval[]>([]);
  const [range, setRange] = useState<ChartRange>("1h");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [detail, history] = await Promise.all([fetchServer(id), fetchHistory(id, range)]);
        if (!cancelled) {
          setServer(detail);
          setPoints(history.points);
          setDowntime(history.downtime || []);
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

  const latest = server?.latest;
  const hw = server?.hardware;
  const extras = server?.host_extras;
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
                <span className={`status-chip ${server.online ? "on" : "off"}`}>
                  {server.online ? "online" : "offline"}
                </span>
              </div>
              <p className="muted mono">
                {server.id} · {server.hostname}
              </p>
              {hw?.cpu_model && <p className="hw-model">{hw.cpu_model}</p>}
              {(cpuPower || hw?.os_name) && (
                <p className="hw-meta muted">{[cpuPower, hw?.os_name].filter(Boolean).join(" · ")}</p>
              )}
            </div>
            {latest && (
              <div className="detail-side">
                <p className="uptime-lg">Uptime {formatUptime(latest.uptime_seconds)}</p>
                <p className="muted mono">
                  Load {latest.load_1.toFixed(2)} · {server.container_running}/{server.container_count} ctr
                </p>
              </div>
            )}
          </div>

          <div className="range-bar">
            <span className="muted">Periode</span>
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

          <MetricsChart points={points} range={range} downtime={downtime} title="Live historik" />

          {latest && (
            <div className="detail-meters">
              <Meter
                large
                label="CPU"
                value={latest.cpu_percent}
                detail={cpuPower ?? undefined}
              />
              <Meter
                large
                label="RAM"
                value={latest.ram_percent}
                detail={`${formatBytes(latest.ram_used_bytes)} / ${formatBytes(latest.ram_total_bytes)}`}
              />
              <Meter
                large
                label="Disk"
                value={latest.disk_percent}
                detail={`${formatBytes(latest.disk_used_bytes)} / ${formatBytes(latest.disk_total_bytes)}`}
              />
              <div className="stat-block">
                <span className="muted">Net RX / TX</span>
                <p className="mono">
                  {formatBytes(latest.net_rx_bytes)} / {formatBytes(latest.net_tx_bytes)}
                </p>
              </div>
            </div>
          )}

          {!!server.containers?.length && (
            <div className="panel">
              <h2>Containers ({server.container_running}/{server.container_count})</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Navn</th>
                      <th>Image</th>
                      <th>State</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...server.containers]
                      .sort((a, b) => Number(b.state === "running") - Number(a.state === "running"))
                      .map((c) => (
                        <tr key={c.id || c.name}>
                          <td className="mono">{c.name}</td>
                          <td className="muted">{c.image}</td>
                          <td>
                            <span className={`pill tiny ${c.state === "running" ? "ok" : "unk"}`}>
                              {c.state || "—"}
                            </span>
                          </td>
                          <td className="muted">{c.status}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(!!extras?.temperatures?.length || !!extras?.gpus?.length) && (
            <div className="focus-grid">
              {!!extras?.temperatures?.length && (
                <div className="panel">
                  <h2>Temperaturer</h2>
                  <div className="chip-grid">
                    {extras.temperatures.map((t) => (
                      <div key={t.label} className="stat-block">
                        <span className="muted">{t.label}</span>
                        <p className="mono">{t.celsius.toFixed(1)}°C</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {!!extras?.gpus?.length && (
                <div className="panel">
                  <h2>GPU</h2>
                  <div className="chip-grid">
                    {extras.gpus.map((g) => (
                      <div key={g.name} className="stat-block">
                        <span className="muted">{g.name}</span>
                        <p className="mono">
                          {g.util_percent != null ? `${g.util_percent.toFixed(0)}%` : "—"}
                          {g.temp_c != null ? ` · ${g.temp_c.toFixed(0)}°C` : ""}
                        </p>
                        {g.mem_used_mb != null && g.mem_total_mb != null && (
                          <p className="muted mono">
                            {g.mem_used_mb.toFixed(0)} / {g.mem_total_mb.toFixed(0)} MB
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {!!extras?.net_interfaces?.length && (
            <div className="panel">
              <h2>Netværk</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Interface</th>
                      <th>RX</th>
                      <th>TX</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...extras.net_interfaces]
                      .sort((a, b) => b.rx_bytes + b.tx_bytes - (a.rx_bytes + a.tx_bytes))
                      .map((n) => (
                        <tr key={n.name}>
                          <td className="mono">{n.name}</td>
                          <td>{formatBytes(n.rx_bytes)}</td>
                          <td>{formatBytes(n.tx_bytes)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
