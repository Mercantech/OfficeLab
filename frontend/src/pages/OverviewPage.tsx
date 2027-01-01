import { useEffect, useState } from "react";
import { ArrowRight, ListFilter, Maximize, Minimize, X } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { fetchAlerts, fetchChecks, fetchServers } from "../api/client";
import ServerCard, { byHost } from "../components/ServerCard";
import Capacity from "../components/Capacity";
import { AlarmList, Issues, problems, ServiceList } from "../components/Events";
import { Notice, Refresh, ThemeToggle, time, Wordmark } from "../components/Controls";
import Trend from "../components/Trend";
import { awaitingData, hasDockerMetrics } from "../utils/format";
import { summarize } from "../utils/capacity";
import { usePolling } from "../usePolling";

async function loadOverview() {
  const [servers, checks, alerts] = await Promise.all([fetchServers(), fetchChecks(), fetchAlerts(5)]);
  return { servers: servers.sort(byHost), alerts, checks: checks.filter((c) => c.enabled) };
}

function WallTools() {
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [clock, setClock] = useState(new Date());
  useEffect(() => {
    const update = () => setFull(Boolean(document.fullscreenElement));
    const timer = setInterval(() => setClock(new Date()), 1000);
    document.addEventListener("fullscreenchange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("fullscreenchange", update);
    };
  }, []);
  return (
    <div className="wall-toolbar">
      <Wordmark />
      <time>{time(clock)}</time>
      <ThemeToggle />
      {document.fullscreenEnabled && (
        <button
          className="icon-btn"
          aria-label="Skift fuldskærm"
          onClick={() =>
            void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(
              () => {},
            )
          }
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      )}
      <Link
        to="/"
        className="icon-btn"
        aria-label="Afslut storskærm"
        onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen();
        }}
      >
        <X />
      </Link>
    </div>
  );
}

export default function OverviewPage({ wall = false }: { wall?: boolean }) {
  const poll = usePolling(loadOverview);
  const [params, setParams] = useSearchParams();
  const [planning, setPlanning] = useState(false);
  const usage = params.get("view") === "usage";
  const dockerOnly = params.get("docker") === "1";
  function option(key: string, value: string) {
    // Two quick clicks can land before React renders the first navigation.
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  const { servers = [], checks = [], alerts = [] } = poll.data ?? {};
  const selected = dockerOnly ? servers.filter(s => s.host_extras?.docker_available === true) : servers;
  const online = selected.filter((s) => s.online);
  const pending = selected.filter(awaitingData).length;
  const dockerHosts = online.filter(hasDockerMetrics);
  const summary = summarize(selected);
  const alertsNow = problems(servers, checks);
  return (
    <div className={wall ? "wall shell" : "stack"}>
      {wall && <WallTools />}
      <div className="page-heading overview-heading">
        <div>
          <h1>{wall ? "Serverstatus" : "Driftsoverblik"}</h1>
          {servers.length > 0 && !poll.error && (
            <div className="facts">
              <span className={online.length + pending < selected.length ? "bad" : pending || !selected.length ? "muted" : "good"}>
                <i />
                {online.length} af {selected.length} {dockerOnly ? "Docker-værter online" : "online"}
              </span>
              {pending > 0 && <span>{pending} afventer</span>}
              {!!dockerHosts.length && <span>{dockerHosts.reduce((n, s) => n + s.container_running, 0)} containere i drift</span>}
              {!usage && <span className="scale-note">Fælles skala pr. ressource</span>}
              {wall && checks.length > 0 && (
                <span>
                  {checks.filter((c) => c.ok).length} af {checks.length} tjenester OK
                </span>
              )}
            </div>
          )}
        </div>
        {!!servers.length && (
          <div className="capacity-controls">
            {!wall && <button className="button" aria-expanded={planning} onClick={() => setPlanning(!planning)}>
              <ListFilter /> Tjek plads
            </button>}
            <div className="segmented" role="group" aria-label="Visning på maskinkort">
              <button aria-pressed={!usage} onClick={() => option("view", "")}>Ledigt</button>
              <button aria-pressed={usage} onClick={() => option("view", "usage")}>Forbrug i %</button>
            </div>
          </div>
        )}
        <Refresh poll={poll} />
      </div>
      <Notice poll={poll} />
      {poll.data && !servers.length && (
        <div className="panel empty">Afventer den første måling fra serverne.</div>
      )}
      {!!servers.length && (
        <>
          <Capacity summary={summary} stale={Boolean(poll.error)} dockerOnly={dockerOnly}
            setDockerOnly={on => option("docker", on ? "1" : "")}
            planning={planning && !wall} close={() => setPlanning(false)} />
          <div className="hosts">
            {!summary.rows.length && <div className="panel empty">Ingen maskiner med Docker-målinger.</div>}
            {summary.rows.map(({ server, capacity }) => (
              <ServerCard key={server.id} server={server} wall={wall} stale={Boolean(poll.error)}
                comparison={usage ? undefined : { capacity, summary }} />
            ))}
          </div>
          <div className="primary-grid">
            <Trend servers={selected.filter(s => !awaitingData(s))} />
            <Issues list={alertsNow} />
          </div>
          <div className="secondary-grid">
            <section className="panel">
              <div className="section-head">
                <h2>Tjenester</h2>
                <Link to="/checks?view=http">
                  Vis alle <ArrowRight />
                </Link>
              </div>
              <ServiceList checks={checks.slice(0, 5)} compact />
            </section>
            <section className="panel">
              <div className="section-head">
                <h2>Seneste alarmer</h2>
                <Link to="/alerts">
                  Vis alle <ArrowRight />
                </Link>
              </div>
              <AlarmList alerts={alerts.slice(0, Math.min(5, Math.max(2, checks.length)))} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}
