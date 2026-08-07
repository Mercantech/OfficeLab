import { useEffect, useState } from "react";
import { fetchServers, type ServerSummary } from "../api/client";
import ServerCard from "../components/ServerCard";

const POLL_MS = 5000;

export default function OverviewPage() {
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await fetchServers();
        if (!cancelled) {
          setServers(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Kunne ikke hente servere");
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
