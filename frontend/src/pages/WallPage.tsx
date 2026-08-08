import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  fetchAlerts,
  fetchChecks,
  fetchServers,
  type AlertEvent,
  type ServerSummary,
  type ServiceCheck,
} from "../api/client";
import { toneForPercent } from "../utils/charts";
import { formatBytes, formatUptime, serverLabel } from "../utils/format";

const POLL_MS = 5000;

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export default function WallPage() {
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [alerts, setAlerts] = useState<AlertEvent[]>([]);
  const [checks, setChecks] = useState<ServiceCheck[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const now = useClock();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [serverData, alertData, checkData] = await Promise.all([
          fetchServers(),
          fetchAlerts(8),
          fetchChecks(),
        ]);
        if (!cancelled) {
          setServers(serverData);
          setAlerts(alertData);
          setChecks(checkData);
          setUpdatedAt(new Date());
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Kunne ikke hente data");
        }
      }
    }
    load();
    const id = window.setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    function onFs() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    function onKey(e: KeyboardEvent) {
      if (e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void toggleFullscreen();
      }
      if (e.key === "Escape" && document.fullscreenElement) {
        void document.exitFullscreen();
      }
    }
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  async function toggleFullscreen() {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  }

  const sorted = useMemo(() => {
    return [...servers].sort((a, b) => {
      if (a.online !== b.online) return a.online ? 1 : -1;
      const aHot = Math.max(a.latest?.cpu_percent ?? 0, a.latest?.ram_percent ?? 0);
      const bHot = Math.max(b.latest?.cpu_percent ?? 0, b.latest?.ram_percent ?? 0);
      return bHot - aHot;
    });
  }, [servers]);

  const online = servers.filter((s) => s.online).length;
  const enabledChecks = checks.filter((c) => c.enabled);
  const checksBad = enabledChecks.filter((c) => c.ok === false);
  const checksOk = enabledChecks.filter((c) => c.ok === true).length;
  const clusterOk = online === servers.length && servers.length > 0 && checksBad.length === 0;
  const avgCpu =
    servers.filter((s) => s.latest).reduce((s, x) => s + (x.latest?.cpu_percent ?? 0), 0) /
    Math.max(1, servers.filter((s) => s.latest).length);

  return (
    <div className={`wall ${clusterOk ? "wall-ok" : "wall-warn"}`}>
      <header className="wall-top">
        <div className="wall-brand">
          <p className="eyebrow">OfficeLab</p>
          <h1>Status wall</h1>
        </div>
        <div className="wall-clock mono">
          <span>{now.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
          <span className="muted">
            {now.toLocaleDateString("da-DK", { weekday: "long", day: "numeric", month: "long" })}
          </span>
        </div>
        <div className="wall-actions">
          <button type="button" className="wall-btn" onClick={() => void toggleFullscreen()}>
            {isFullscreen ? "Afslut fuldskærm" : "Fuldskærm (F)"}
          </button>
          <Link className="wall-btn ghost" to="/">
            Luk wall
          </Link>
        </div>
      </header>

      {error && <p className="error wall-error">{error}</p>}

      <div className="wall-kpis">
        <div className={`wall-kpi ${clusterOk ? "ok" : "bad"}`}>
          <span>Cluster</span>
          <strong>{clusterOk ? "OK" : "ATTENTION"}</strong>
        </div>
        <div className="wall-kpi">
          <span>Online</span>
          <strong className={online === servers.length && servers.length ? "tone-text-ok" : "tone-text-hot"}>
            {online}/{servers.length || 0}
          </strong>
        </div>
        <div className="wall-kpi">
          <span>Checks</span>
          <strong className={checksBad.length ? "tone-text-hot" : "tone-text-ok"}>
            {checksBad.length ? `${checksBad.length} fejl` : `${checksOk} ok`}
          </strong>
        </div>
        <div className="wall-kpi">
          <span>Snit CPU</span>
          <strong>{Number.isFinite(avgCpu) ? `${avgCpu.toFixed(0)}%` : "—"}</strong>
        </div>
        <div className="wall-kpi">
          <span>Opdateret</span>
          <strong className="mono wall-updated">
            {updatedAt
              ? updatedAt.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
              : "…"}
          </strong>
        </div>
      </div>

      {(enabledChecks.length > 0 || alerts.length > 0) && (
        <div className="wall-strips">
          {enabledChecks.length > 0 && (
            <div className="wall-strip">
              <h2>Checks</h2>
              <div className="check-pills wall-pills">
                {enabledChecks.map((c) => (
                  <span
                    key={c.id}
                    className={`pill ${c.ok === true ? "ok" : c.ok === false ? "bad" : "unk"}`}
                  >
                    {c.name}
                    {c.latency_ms != null ? ` · ${Math.round(c.latency_ms)}ms` : ""}
                  </span>
                ))}
              </div>
            </div>
          )}
          {alerts.length > 0 && (
            <div className="wall-strip">
              <h2>Alerts</h2>
              <ul className="wall-alerts">
                {alerts.slice(0, 4).map((a) => (
                  <li key={a.id}>
                    <span className="mono muted">
                      {new Date(a.created_at).toLocaleTimeString("da-DK", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span>{a.message.replace(/\*\*/g, "")}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="wall-grid">
        {sorted.map((server) => (
          <WallTile key={server.id} server={server} />
        ))}
        {!sorted.length && !error && <p className="empty">Ingen servere endnu</p>}
      </div>
    </div>
  );
}

function WallTile({ server }: { server: ServerSummary }) {
  const latest = server.latest;
  const hot =
    !!latest &&
    (latest.cpu_percent >= 90 || latest.ram_percent >= 90 || latest.disk_percent >= 90);
  const top = [...(server.containers || [])]
    .filter((c) => c.state === "running" && c.cpu_percent != null)
    .sort((a, b) => (b.cpu_percent ?? 0) - (a.cpu_percent ?? 0))[0];

  return (
    <article className={`wall-tile ${server.online ? "" : "is-offline"} ${hot ? "is-hot" : ""}`}>
      <div className="wall-tile-head">
        <span className={`status-dot ${server.online ? "on" : "off"}`} />
        <div>
          <h2>{serverLabel(server)}</h2>
          <p className="muted mono">{server.hostname}</p>
        </div>
        <span className={`status-chip ${server.online ? "on" : "off"}`}>
          {server.online ? "online" : "offline"}
        </span>
      </div>

      {latest ? (
        <>
          <div className="wall-metrics">
            <Metric label="CPU" value={latest.cpu_percent} />
            <Metric label="RAM" value={latest.ram_percent} />
            <Metric label="Disk" value={latest.disk_percent} />
          </div>
          <p className="wall-meta muted">
            {[
              formatUptime(latest.uptime_seconds) + " up",
              `${server.container_running}/${server.container_count} ctr`,
              server.hardware?.ram_total_bytes
                ? formatBytes(server.hardware.ram_total_bytes)
                : null,
              top ? `top ${top.name.slice(0, 16)} ${top.cpu_percent!.toFixed(0)}%` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="wall-bars">
            <Bar value={latest.cpu_percent} />
            <Bar value={latest.ram_percent} />
            <Bar value={latest.disk_percent} />
          </div>
        </>
      ) : (
        <p className="muted">Ingen metrics</p>
      )}
    </article>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className={`wall-metric tone-text-${toneForPercent(value)}`}>
      <span>{label}</span>
      <strong>{value.toFixed(0)}%</strong>
    </div>
  );
}

function Bar({ value }: { value: number }) {
  const tone = toneForPercent(value);
  return (
    <div className="wall-bar-track">
      <div className={`wall-bar-fill tone-${tone}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}
