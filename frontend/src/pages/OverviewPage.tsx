import { useEffect, useState } from "react";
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

  const online = servers.filter((s) => s.online).length;
  const checksOk = checks.filter((c) => c.enabled && c.ok === true).length;
  const checksBad = checks.filter((c) => c.enabled && c.ok === false).length;

  return (
    <section className="page">
      <div className="page-intro">
        <h1>Servere</h1>
        <p className="muted">
          {loading
            ? "Henter…"
            : `${online}/${servers.length} online · opdateres hvert ${POLL_MS / 1000}s`}
        </p>
      </div>

      {error && <p className="error">{error}</p>}

      {checks.length > 0 && (
        <div className="strip">
          <div className="strip-head">
            <h2>Service checks</h2>
            <Link to="/checks">Alle checks →</Link>
          </div>
          <div className="check-pills">
            {checks
              .filter((c) => c.enabled)
              .map((c) => (
                <span
                  key={c.id}
                  className={`pill ${c.ok === true ? "ok" : c.ok === false ? "bad" : "unk"}`}
                  title={c.url}
                >
                  {c.name}
                  {c.latency_ms != null ? ` · ${Math.round(c.latency_ms)}ms` : ""}
                </span>
              ))}
            {checksOk + checksBad === 0 && <span className="muted">Ingen resultater endnu</span>}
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
            {alerts.map((a) => (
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

      {!loading && !error && servers.length === 0 && (
        <p className="empty">Ingen servere endnu. Start en agent med unik SERVER_ID.</p>
      )}
      <div className="server-grid">
        {servers.map((server) => (
          <ServerCard key={server.id} server={server} />
        ))}
      </div>
    </section>
  );
}
