import { useEffect, useState } from "react";
import { ArrowRight, Maximize, Minimize, X } from "lucide-react";
import { Link } from "react-router-dom";
import { fetchAlerts, fetchChecks, fetchServers } from "../api/client";
import ServerCard, { byHost, freeDisk } from "../components/ServerCard";
import { AlarmList, Issues, problems, ServiceList } from "../components/Events";
import { Notice, Refresh, ThemeToggle, time, Wordmark, decimal } from "../components/Controls";
import Trend from "../components/Trend";
import { awaitingData, formatBytes, hasDockerMetrics } from "../utils/format";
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
  const { servers = [], checks = [], alerts = [] } = poll.data ?? {};
  const online = servers.filter((s) => s.online);
  const pending = servers.filter(awaitingData).length;
  const dockerHosts = online.filter(hasDockerMetrics);
  const free = online.map(freeDisk);
  const alertsNow = problems(servers, checks);
  return (
    <div className={wall ? "wall shell" : "stack"}>
      {wall && <WallTools />}
      <div className="page-heading">
        <div>
          <h1>{wall ? "Serverstatus" : "Driftsoverblik"}</h1>
          {servers.length > 0 && !poll.error && (
            <div className="facts">
              <span className={online.length + pending < servers.length ? "bad" : pending ? "muted" : "good"}>
                <i />
                {online.length} af {servers.length} online
              </span>
              {pending > 0 && <span>{pending} afventer</span>}
              {!!dockerHosts.length && <span>{dockerHosts.reduce((n, s) => n + s.container_running, 0)} containere i drift</span>}
              {wall && online.length > 0 && (
                <span>
                  Gns. CPU{" "}
                  {decimal(online.reduce((sum, s) => sum + (s.latest?.cpu_percent ?? 0), 0) / online.length)}{" "}
                  %
                </span>
              )}
              {wall && checks.length > 0 && (
                <span>
                  {checks.filter((c) => c.ok).length} af {checks.length} tjenester OK
                </span>
              )}
              {free.length > 0 && free.every((n) => n != null) && (
                <span>
                  {formatBytes(free.reduce<number>((n, f) => n + (f ?? 0), 0))} ledig på systemdiske
                  {online.length < servers.length ? " (online)" : ""}
                </span>
              )}
            </div>
          )}
        </div>
        <Refresh poll={poll} />
      </div>
      <Notice poll={poll} />
      {poll.data && !servers.length && (
        <div className="panel empty">Afventer den første måling fra serverne.</div>
      )}
      {!!servers.length && (
        <>
          <div className="hosts">
            {servers.map((s) => (
              <ServerCard key={s.id} server={s} wall={wall} stale={Boolean(poll.error)} />
            ))}
          </div>
          <div className="primary-grid">
            <Trend servers={servers.filter(s => !awaitingData(s))} />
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
