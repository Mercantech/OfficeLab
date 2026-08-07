import { useEffect, useState } from "react";
import { fetchAlerts, type AlertEvent } from "../api/client";

export default function AlertsPage() {
  const [alerts, setAlerts] = useState<AlertEvent[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await fetchAlerts(100);
        if (!cancelled) {
          setAlerts(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Fejl");
      }
    }
    load();
    const id = window.setInterval(load, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  return (
    <section className="page">
      <div className="page-intro">
        <h1>Alerts</h1>
        <p className="muted">Offline og threshold-events</p>
      </div>
      {error && <p className="error">{error}</p>}
      {alerts.length === 0 && !error && <p className="empty">Ingen alerts endnu</p>}
      <ul className="alert-list">
        {alerts.map((a) => (
          <li key={a.id}>
            <div>
              <span className={`pill tiny ${a.kind === "offline" ? "bad" : "warm"}`}>{a.kind}</span>
              <span className="mono muted" style={{ marginLeft: "0.6rem" }}>
                {new Date(a.created_at).toLocaleString("da-DK")}
              </span>
            </div>
            <p>{a.message.replace(/\*\*/g, "")}</p>
            {a.server_id && <p className="muted mono">{a.server_id}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
