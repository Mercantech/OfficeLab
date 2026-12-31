import { useState } from "react";
import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import { fetchServers } from "../api/client";
import { Notice, Refresh, decimal } from "../components/Controls";
import { byHost, detailPath, freeDisk } from "../components/ServerCard";
import Trend from "../components/Trend";
import { usePolling } from "../usePolling";
import { serverLabel, formatBytes, formatUptime, hasDockerMetrics, awaitingData } from "../utils/format";

export default function ComparePage() {
  const poll = usePolling(fetchServers);
  const [hidden, setHidden] = useState<string[]>([]);
  const servers = [...(poll.data ?? [])].sort(byHost);
  const selected = servers.filter((s) => !hidden.includes(s.id));
  return (
    <div className="stack">
      <div className="page-heading">
        <h1>Sammenlign</h1>
        <Refresh poll={poll} />
      </div>
      <Notice poll={poll} />
      {servers.length > 0 ? (
        <>
          <div className="choices">
            {servers.map((s) => (
              <button
                key={s.id}
                className="button"
                aria-pressed={!hidden.includes(s.id)}
                disabled={selected.length === 1 && selected[0].id === s.id}
                onClick={() =>
                  setHidden((prev) =>
                    prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                  )
                }
              >
                {!hidden.includes(s.id) && <Check />}
                {serverLabel(s)}
              </button>
            ))}
          </div>
          <Trend servers={selected.filter(s => !awaitingData(s))} full />
          <div className="panel compare">
            <table>
              <thead>
                <tr>
                  {["Server", "CPU", "RAM", "Disk", "Ledig disk", "Containere", "Oppetid"].map((l) => (
                    <th key={l}>{l}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selected.map((s) => {
                  const m = s.latest;
                  const free = freeDisk(s);
                  return (
                    <tr key={s.id}>
                      <td>
                        <Link to={detailPath(s)}>{serverLabel(s)}</Link>
                        {awaitingData(s) ? <small className="muted"> · Afventer</small> : !s.online && <small className="bad"> · Offline</small>}
                      </td>
                      {[m?.cpu_percent, m?.ram_percent, m?.disk_percent].map((x, i) => (
                        <td key={i}>{x == null ? "—" : decimal(x) + " %"}</td>
                      ))}
                      <td>{free == null ? "—" : formatBytes(free)}</td>
                      <td>
                        {hasDockerMetrics(s) ? `${s.container_running}/${s.container_count}` : "—"}
                      </td>
                      <td>{m ? formatUptime(m.uptime_seconds) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        poll.data && <div className="empty">Ingen servere at sammenligne</div>
      )}
    </div>
  );
}
