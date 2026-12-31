import { useState } from "react";
import { fetchAlerts, fetchServers } from "../api/client";
import { AlarmList, kinds } from "../components/Events";
import { Notice, Refresh } from "../components/Controls";
import { usePolling } from "../usePolling";
import { serverLabel } from "../utils/format";

async function load() {
  return Promise.all([fetchAlerts(250), fetchServers()]);
}
export default function AlertsPage() {
  const poll = usePolling(load, 30000);
  const [all, servers] = poll.data ?? [[], []];
  const [host, setHost] = useState("");
  const [type, setType] = useState("");
  const [limit, setLimit] = useState(25);
  const list = all.filter((a) => (!host || a.server_id === host) && (!type || type === a.kind));
  return (
    <div className="stack">
      <div className="page-heading">
        <h1>Alarmer</h1>
        <Refresh poll={poll} />
      </div>
      <Notice poll={poll} />
      {poll.data && (
        <section className="panel">
          <div className="section-head filters">
            <h2>Hændelser ({list.length})</h2>
            <select
              value={host}
              aria-label="Server"
              onChange={(e) => {
                setHost(e.target.value);
                setLimit(25);
              }}
            >
              <option value="">Alle servere</option>
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {serverLabel(s)}
                </option>
              ))}
            </select>
            <select
              value={type}
              aria-label="Alarmtype"
              onChange={(e) => {
                setType(e.target.value);
                setLimit(25);
              }}
            >
              <option value="">Alle typer</option>
              {[...new Set(all.map((a) => a.kind))].map((k) => (
                <option key={k} value={k}>
                  {kinds[k] ?? k}
                </option>
              ))}
            </select>
          </div>
          <AlarmList alerts={list.slice(0, limit)} />
          {list.length > limit && (
            <button className="quiet more" onClick={() => setLimit((n) => n + 25)}>
              Vis flere
            </button>
          )}
        </section>
      )}
    </div>
  );
}
