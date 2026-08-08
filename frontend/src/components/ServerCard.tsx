import { Link } from "react-router-dom";
import type { ServerSummary } from "../api/client";
import { formatBytes, formatCpuPower, formatUptime, serverLabel } from "../utils/format";
import { toneForPercent } from "../utils/charts";
import Meter from "./Meter";

type Props = {
  server: ServerSummary;
};

export default function ServerCard({ server }: Props) {
  const latest = server.latest;
  const hw = server.hardware;
  const extras = server.host_extras;
  const cpuPower = formatCpuPower(hw);
  const maxTemp = extras?.temperatures?.length
    ? Math.max(...extras.temperatures.map((t) => t.celsius))
    : null;
  const gpu = extras?.gpus?.[0];
  const hot =
    !!latest &&
    (latest.cpu_percent >= 90 || latest.ram_percent >= 90 || latest.disk_percent >= 90);

  return (
    <Link
      className={`server-card ${server.online ? "" : "is-offline"} ${hot ? "is-hot" : ""}`}
      to={`/servers/${encodeURIComponent(server.id)}`}
    >
      <div className="server-card-top">
        <span className={`status-dot ${server.online ? "on" : "off"}`} />
        <div className="server-card-title">
          <div className="title-line">
            <h2>{serverLabel(server)}</h2>
            <span className={`status-chip ${server.online ? "on" : "off"}`}>
              {server.online ? "online" : "offline"}
            </span>
          </div>
          <p className="muted mono">{server.hostname}</p>
        </div>
      </div>

      {latest ? (
        <>
          <div className="hero-metrics">
            <div className={`hero-metric tone-text-${toneForPercent(latest.cpu_percent)}`}>
              <span className="muted">CPU</span>
              <strong>{latest.cpu_percent.toFixed(0)}%</strong>
            </div>
            <div className={`hero-metric tone-text-${toneForPercent(latest.ram_percent)}`}>
              <span className="muted">RAM</span>
              <strong>{latest.ram_percent.toFixed(0)}%</strong>
            </div>
            <div className={`hero-metric tone-text-${toneForPercent(latest.disk_percent)}`}>
              <span className="muted">Disk</span>
              <strong>{latest.disk_percent.toFixed(0)}%</strong>
            </div>
          </div>

          {hw?.cpu_model && <p className="hw-model">{hw.cpu_model}</p>}
          <p className="hw-meta muted">
            {[
              cpuPower,
              hw?.ram_total_bytes ? formatBytes(hw.ram_total_bytes) + " RAM" : null,
              formatUptime(latest.uptime_seconds) + " up",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>

          <div className="badge-row">
            <span className="badge">
              {server.container_running}/{server.container_count} ctr
            </span>
            {(() => {
              const top = [...(server.containers || [])]
                .filter((c) => c.state === "running" && c.cpu_percent != null)
                .sort((a, b) => (b.cpu_percent ?? 0) - (a.cpu_percent ?? 0))[0];
              return top ? (
                <span className="badge" title={top.name}>
                  top {top.name.slice(0, 14)} {top.cpu_percent!.toFixed(0)}%
                </span>
              ) : null;
            })()}
            {maxTemp != null && <span className="badge">{maxTemp.toFixed(0)}°C</span>}
            {gpu && (
              <span className="badge">
                GPU {gpu.util_percent != null ? `${gpu.util_percent.toFixed(0)}%` : "·"}
              </span>
            )}
            {hw?.disk_total_bytes != null && (
              <span className="badge">{formatBytes(hw.disk_total_bytes)}</span>
            )}
          </div>

          <Meter
            label="RAM detail"
            value={latest.ram_percent}
            detail={`${formatBytes(latest.ram_used_bytes)} / ${formatBytes(latest.ram_total_bytes)}`}
          />
          <Meter
            label="Disk detail"
            value={latest.disk_percent}
            detail={`${formatBytes(latest.disk_used_bytes)} / ${formatBytes(latest.disk_total_bytes)}`}
          />
        </>
      ) : (
        <p className="muted">Ingen metrics endnu</p>
      )}
    </Link>
  );
}
