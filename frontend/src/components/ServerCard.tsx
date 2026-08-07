import { Link } from "react-router-dom";
import type { ServerSummary } from "../api/client";
import { formatBytes, formatCpuPower, formatUptime, serverLabel } from "../utils/format";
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

  return (
    <Link className="server-card" to={`/servers/${encodeURIComponent(server.id)}`}>
      <div className="server-card-top">
        <span className={`status-dot ${server.online ? "on" : "off"}`} />
        <div>
          <h2>{serverLabel(server)}</h2>
          <p className="muted mono">{server.hostname}</p>
        </div>
      </div>
      {latest ? (
        <>
          {hw?.cpu_model && <p className="hw-model">{hw.cpu_model}</p>}
          {(cpuPower || hw?.ram_total_bytes) && (
            <p className="hw-meta muted">
              {[
                cpuPower,
                hw?.ram_total_bytes ? `${formatBytes(hw.ram_total_bytes)} RAM` : null,
                hw?.disk_total_bytes ? `${formatBytes(hw.disk_total_bytes)} disk` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <div className="badge-row">
            <span className="badge">
              {server.container_running}/{server.container_count} containers
            </span>
            {maxTemp != null && <span className="badge">{maxTemp.toFixed(0)}°C</span>}
            {gpu && (
              <span className="badge">
                GPU {gpu.util_percent != null ? `${gpu.util_percent.toFixed(0)}%` : "·"}
              </span>
            )}
          </div>
          <p className="uptime">Uptime {formatUptime(latest.uptime_seconds)}</p>
          <Meter label="CPU" value={latest.cpu_percent} detail={cpuPower ?? undefined} />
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
        </>
      ) : (
        <p className="muted">Ingen metrics endnu</p>
      )}
    </Link>
  );
}
