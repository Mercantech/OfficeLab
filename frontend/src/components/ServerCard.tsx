import { Link } from "react-router-dom";
import type { ServerSummary } from "../api/client";
import { formatUptime, serverLabel } from "../utils/format";
import Meter from "./Meter";

type Props = {
  server: ServerSummary;
};

export default function ServerCard({ server }: Props) {
  const latest = server.latest;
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
          <p className="uptime">Uptime {formatUptime(latest.uptime_seconds)}</p>
          <Meter label="CPU" value={latest.cpu_percent} />
          <Meter label="RAM" value={latest.ram_percent} />
          <Meter label="Disk" value={latest.disk_percent} />
        </>
      ) : (
        <p className="muted">Ingen metrics endnu</p>
      )}
    </Link>
  );
}
