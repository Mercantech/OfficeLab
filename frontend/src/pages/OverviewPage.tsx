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
import ServerCard from "../components/ServerCard";

const POLL_MS = 5000;

export default function OverviewPage() {
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [alerts, setAlerts] = useState<AlertEvent[]>([]);
  const [checks, setChecks] = useState<ServiceCheck[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [serverData, alertData, checkData] = await Promise.all([
          fetchServers(),
          fetchAlerts(5),
          fetchChecks(),
        ]);
        if (!cancelled) {
          setServers(serverData);
          setAlerts(alertData);
          setChecks(checkData);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Kunne ikke hente data");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    const id = window.setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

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
  const checksOk = enabledChecks.filter((c) => c.ok === true).length;
  const checksBad = enabledChecks.filter((c) => c.ok === false).length;
  const avgCpu =
    servers.filter((s) => s.latest).reduce((sum, s) => sum + (s.latest?.cpu_percent ?? 0), 0) /
    Math.max(1, servers.filter((s) => s.latest).length);

  return (
    <section className="page">
      <div className="page-intro cluster-intro">
        <div>
          <p className="eyebrow">Office cluster</p>
          <h1>Servere</h1>
          <p className="muted">
            {loading
              ? "Henter…"
              : `${online}/${servers.length} online · live hvert ${POLL_MS / 1000}s`}
          </p>
        </div>
        <Link className="wall-launch" to="/wall">
          Åbn status wall →
        </Link>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="kpi-row">
        <div className="kpi">
          <span className="muted">Online</span>
          <strong className={online === servers.length && servers.length ? "tone-text-ok" : "tone-text-hot"}>
            {online}/{servers.length || 0}
          </strong>
        </div>
        <div className="kpi">
          <span className="muted">Checks</span>
          <strong className={checksBad ? "tone-text-hot" : "tone-text-ok"}>
            {checksBad ? `${checksBad} fejl` : `${checksOk} ok`}
          </strong>
        </div>
        <div className="kpi">
          <span className="muted">Snit CPU</span>
          <strong>{Number.isFinite(avgCpu) ? `${avgCpu.toFixed(0)}%` : "—"}</strong>
        </div>
        <div className="kpi">
          <span className="muted">Alerts</span>
          <strong>{alerts.length ? alerts[0].kind : "roligt"}</strong>
        </div>
      </div>

      {(enabledChecks.length > 0 || alerts.length > 0) && (
        <div className="focus-grid">
          {enabledChecks.length > 0 && (
            <div className="strip">
              <div className="strip-head">
                <h2>Service checks</h2>
                <Link to="/checks">Alle →</Link>
              </div>
              <div className="check-pills">
                {enabledChecks.map((c) => (
                  <span
                    key={c.id}
                    className={`pill ${c.ok === true ? "ok" : c.ok === false ? "bad" : "unk"}`}
                    title={c.url}
                  >
                    {c.name}
                    {c.latency_ms != null ? ` · ${Math.round(c.latency_ms)}ms` : ""}
                  </span>
                ))}
              </div>
            </div>
          )}

          {alerts.length > 0 && (
            <div className="strip">
              <div className="strip-head">
                <h2>Seneste alerts</h2>
                <Link to="/alerts">Historik →</Link>
              </div>
              <ul className="alert-list compact">
                {alerts.slice(0, 3).map((a) => (
                  <li key={a.id}>
                    <span className="mono muted">
                      {new Date(a.created_at).toLocaleString("da-DK")}
                    </span>
                    <span>{a.message.replace(/\*\*/g, "")}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {!loading && !error && servers.length === 0 && (
        <p className="empty">Ingen servere endnu. Start en agent med unik SERVER_ID.</p>
      )}

      <div className="section-label">
        <h2>Maskiner</h2>
        <p className="muted">Offline og højt load øverst</p>
      </div>

      <div className="server-grid">
        {sorted.map((server) => (
          <ServerCard key={server.id} server={server} />
        ))}
      </div>
    </section>
  );
}
