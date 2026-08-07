import { useEffect, useState } from "react";
import { fetchChecks, type ServiceCheck } from "../api/client";

export default function ChecksPage() {
  const [checks, setChecks] = useState<ServiceCheck[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await fetchChecks();
        if (!cancelled) {
          setChecks(data);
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
        <h1>Service checks</h1>
        <p className="muted">Konfigureres via SERVICE_CHECKS i Dokploy</p>
      </div>
      {error && <p className="error">{error}</p>}
      {checks.length === 0 && !error && (
        <p className="empty">Ingen checks. Sæt SERVICE_CHECKS i miljøvariabler.</p>
      )}
      <div className="table-wrap panel">
        <table>
          <thead>
            <tr>
              <th>Navn</th>
              <th>Status</th>
              <th>Latency</th>
              <th>Interval</th>
              <th>URL</th>
            </tr>
          </thead>
          <tbody>
            {checks.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>
                  <span
                    className={`pill tiny ${c.ok === true ? "ok" : c.ok === false ? "bad" : "unk"}`}
                  >
                    {c.ok === true ? "OK" : c.ok === false ? "FAIL" : "—"}
                    {c.status_code != null ? ` ${c.status_code}` : ""}
                  </span>
                </td>
                <td className="mono">
                  {c.latency_ms != null ? `${Math.round(c.latency_ms)} ms` : "—"}
                </td>
                <td className="mono">{c.interval_seconds}s</td>
                <td className="muted mono">{c.url}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
