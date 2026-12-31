import { useState } from "react";
import { fetchChecks } from "../api/client";
import { ServiceList } from "../components/Events";
import { Notice, Refresh } from "../components/Controls";
import { usePolling } from "../usePolling";

export default function ChecksPage() {
  const poll = usePolling(fetchChecks, 30000);
  const [filter, setFilter] = useState("Alle");
  const checks = poll.data ?? [];
  const enabled = checks.filter((c) => c.enabled);
  const failed = enabled.filter((c) => c.ok === false);
  return (
    <div className="stack">
      <div className="page-heading">
        <h1>Tjenester</h1>
        <Refresh poll={poll} />
      </div>
      <Notice poll={poll} />
      {poll.data && (
        <section className="panel">
          <div className="section-head">
            <h2>HTTP-kontroller</h2>
            <div className="segmented">
              {["Alle", "Aktive", "Fejl"].map((label) => (
                <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <ServiceList checks={filter === "Aktive" ? enabled : filter === "Fejl" ? failed : checks} />
        </section>
      )}
    </div>
  );
}
