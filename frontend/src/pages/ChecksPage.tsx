import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Boxes, FileText, Globe, LockKeyhole, Monitor, RotateCw, Search, Server, Terminal, X,
} from "lucide-react";
import { fetchChecks, fetchServers, type ServerSummary } from "../api/client";
import { ServiceList } from "../components/Events";
import { Notice, Refresh } from "../components/Controls";
import { statusOf } from "../components/ContainerTable";
import { byHost, detailPath, lineColor } from "../components/ServerCard";
import {
  OperationDialog, TerminalDialog, terminalFor, unavailable, type Selection,
} from "../components/OperationDialog";
import { usePolling } from "../usePolling";
import { awaitingData, hasDockerMetrics, isWindows, serverLabel } from "../utils/format";
import "../operations.css";

function HttpChecks({ checks }: { checks: Awaited<ReturnType<typeof fetchChecks>> }) {
  const [filter, setFilter] = useState("Alle");
  const enabled = checks.filter((c) => c.enabled);
  const failed = enabled.filter((c) => c.ok === false);
  return (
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
  );
}

function hostState(server: ServerSummary) {
  if (awaitingData(server)) return "Afventer data";
  if (!server.online) return "Offline";
  if (!hasDockerMetrics(server)) return "Online · Ingen Docker-data";
  return server.container_running + " af " + server.container_count + " kører";
}

function Services({ servers, stale, refresh }: {
  servers: ServerSummary[]; stale: boolean; refresh: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const host = params.get("server");
  const query = params.get("q") || "";
  const filter = params.get("filter") || "";
  const [terminal, setTerminal] = useState<ServerSummary>();
  const [selection, setSelection] = useState<Selection>();
  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === "server" && /^[a-f\d]{12}$/.test(query)) next.delete("q");
    setParams(next, { replace: true });
  }
  const machines = [...servers].sort(byHost);
  const selected = machines.find(s => s.id === host);
  const rows = machines
    .filter(s => !host || s.id === host)
    .flatMap(server => server.containers.map(item => ({ server, item, status: statusOf(item) })));
  const term = query.trim().toLowerCase();
  const matches = rows.filter(({ server, item, status }) => {
    if (filter === "restart" && unavailable(server, item, stale, "restart")) return false;
    if (filter === "logs" && unavailable(server, item, stale, "logs")) return false;
    if (filter === "issues" && status.rank !== 0) return false;
    if (filter === "stopped" && item.state === "running") return false;
    return [item.name, item.image, item.id, serverLabel(server), status.label, ...(item.ports ?? [])]
      .some(value => value.toLowerCase().includes(term));
  }).sort((a, b) => a.status.rank - b.status.rank || a.item.name.localeCompare(b.item.name, "da"));
  return (
    <>
      <div className="ops-hosts" role="group" aria-label="Vælg maskine">
        {machines.map(server => {
          const Icon = isWindows(server) ? Monitor : Server;
          return (
            <div className="panel ops-host" key={server.id} data-selected={server.id === host}>
              <button
                className="ops-select"
                aria-pressed={server.id === host}
                onClick={() => update("server", server.id === host ? "" : server.id)}
              >
                <Icon color={lineColor(server.id)} size={19} />
                <strong>{serverLabel(server)}</strong>
                <small className={!server.online && !awaitingData(server) ? "bad" : "muted"}>
                  {hostState(server)}
                </small>
              </button>
              {terminalFor(server) && (
                <button
                  className="icon-btn"
                  title={"SSH-terminal · " + serverLabel(server)}
                  aria-label={"SSH-terminal · " + serverLabel(server)}
                  onClick={() => setTerminal(server)}
                >
                  <Terminal />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <section className="panel ops-list">
        <div className="section-head">
          <h2>
            {selected ? serverLabel(selected) : "Alle maskiner"}
            <span className="count muted">{matches.length}</span>
          </h2>
          {host && <button className="quiet" onClick={() => update("server", "")}>Vis alle <X /></button>}
          <div className="ops-tools">
            <label className="ops-search">
              <Search size={16} />
              <input
                type="search" aria-label="Søg i tjenester" placeholder="Søg i tjenester…"
                value={query} onChange={event => update("q", event.target.value)}
              />
            </label>
            <select aria-label="Filtrér tjenester" value={filter} onChange={event => update("filter", event.target.value)}>
              <option value="">Alle tjenester</option>
              <option value="issues">Fejl</option>
              <option value="stopped">Kører ikke</option>
              <option value="logs">Med logs</option>
              <option value="restart">Kan genstartes</option>
            </select>
          </div>
        </div>
        {matches.length > 0 ? (
          <ul className="ops-rows">
            {matches.map(({ server, item, status }) => {
              const Status = status.icon;
              const logs = unavailable(server, item, stale, "logs");
              const restart = unavailable(server, item, stale, "restart");
              return (
                <li key={server.id + ":" + item.id}>
                  <div className="ops-name">
                    <strong title={item.name}>{item.name}</strong>
                    <small title={item.image}>{item.image}</small>
                  </div>
                  <Link className="ops-machine" to={detailPath(server)}>
                    <i style={{ background: lineColor(server.id) }} />{serverLabel(server)}
                  </Link>
                  {server.online && !stale ? (
                    <span title={item.status} className={"ops-state " + (status.rank === 0 ? "bad" : status.rank < 3 ? "warn" : "muted")}>
                      <Status size={15} />{status.label}
                    </span>
                  ) : <span className="ops-state muted">{stale ? "Ukendt" : "Offline"}</span>}
                  <div className="ops-actions">
                    <button className="button" disabled={!!logs} title={logs || "Vis logs"}
                      aria-label={"Vis logs for " + item.name}
                      onClick={() => setSelection({ server, item, action: "logs" })}>
                      <FileText /> Logs
                    </button>
                    <button className="button" disabled={!!restart} title={restart || "Genstart tjenesten"}
                      aria-label={"Genstart " + item.name}
                      onClick={() => setSelection({ server, item, action: "restart" })}>
                      {restart ? <LockKeyhole /> : <RotateCw />} Genstart
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="empty">
            {host && !selected ? "Maskinen findes ikke." :
              selected && !hasDockerMetrics(selected) ? (
                <>
                  Ingen Docker-data fra denne maskine.
                  {terminalFor(selected) && (
                    <button className="button" onClick={() => setTerminal(selected)}>
                      <Terminal /> Åbn SSH-terminal
                    </button>
                  )}
                </>
              ) :
              rows.length ? "Ingen tjenester matcher dit filter." : "Ingen registrerede containere."}
            {(query || filter) && <button className="quiet" onClick={() => setParams(host ? { server: host } : {}, { replace: true })}>Ryd filtre</button>}
          </div>
        )}
      </section>
      {terminal && <TerminalDialog server={terminal} close={() => setTerminal(undefined)} />}
      {selection && (
        <OperationDialog selection={selection} servers={servers} stale={stale}
          refresh={refresh} close={() => setSelection(undefined)} />
      )}
    </>
  );
}

export default function ChecksPage() {
  const [params, setParams] = useSearchParams();
  const http = params.get("view") === "http";
  const hosts = usePolling(fetchServers);
  const checks = usePolling(fetchChecks, 30000);
  const poll = http ? checks : hosts;
  const failed = checks.data?.filter(c => c.enabled && c.ok === false).length;
  function showHttp(value: boolean) {
    const next = new URLSearchParams(params);
    if (value) next.set("view", "http");
    else next.delete("view");
    setParams(next);
  }
  return (
    <div className="stack">
      <div className="page-heading ops-heading">
        <h1>Tjenester</h1>
        <div className="segmented" role="group" aria-label="Visning">
          <button aria-pressed={!http} onClick={() => showHttp(false)}><Boxes size={15} /> Containere</button>
          <button aria-pressed={http} onClick={() => showHttp(true)}>
            <Globe size={15} /> HTTP-kontroller
            {!!failed && <span className="bad">{failed}</span>}
          </button>
        </div>
        <Refresh poll={poll} />
      </div>
      <Notice poll={poll} />
      {http ? checks.data && <HttpChecks checks={checks.data} /> :
        hosts.data && <Services servers={hosts.data} stale={!!hosts.error} refresh={hosts.refresh} />}
    </div>
  );
}
