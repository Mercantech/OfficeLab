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
  const cpuPower = formatCpuPower(hw);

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
          {(cpuPower || hw?.os_name) && (
            <p className="hw-meta muted">
              {[cpuPower, hw?.ram_total_bytes ? formatBytes(hw.ram_total_bytes) + " RAM" : null, hw?.disk_total_bytes ? formatBytes(hw.disk_total_bytes) + " disk" : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <p className="uptime">Uptime {formatUptime(latest.uptime_seconds)}</p>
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
        </>
      ) : (
        <p className="muted">Ingen metrics endnu</p>
      )}
    </Link>
  );
}
