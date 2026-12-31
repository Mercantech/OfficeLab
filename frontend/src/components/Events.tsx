import {
  Bell,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  Globe,
  TriangleAlert,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { AlertEvent, ServerSummary, ServiceCheck } from "../api/client";
import { awaitingData, serverLabel } from "../utils/format";
import { stamp } from "./Controls";
import { detailPath, problemPath } from "./ServerCard";
import { isContainerIssue } from "./ContainerTable";

export const kinds: Record<string, string> = {
  container: "Containere",
  cpu: "CPU",
  ram: "RAM",
  disk: "Disk",
  offline: "Offline",
};
export function plain(message: string) {
  return message
    .replace(/\*\*/g, "")
    .replace(/^[🔴⚠️\s]+/u, "")
    .replace("threshold", "grænse");
}

export function AlarmList({ alerts }: { alerts: AlertEvent[] }) {
  if (!alerts.length) return <div className="empty">Ingen alarmer</div>;
  return (
    <div className="event-list">
      {alerts.map((a) => {
        const row = (
          <>
            <Bell className="warn" />
            <div>
              <strong>{plain(a.message)}</strong>
              <small>
                {kinds[a.kind] ?? a.kind} · {stamp(a.created_at)}
              </small>
            </div>
            {a.server_id && <ChevronRight />}
          </>
        );
        return a.server_id ? (
          <Link
            className="event"
            key={a.id}
            to={
              "/servers/" +
              encodeURIComponent(a.server_id) +
              (a.kind === "container" ? "?filter=issues#containers" : "")
            }
          >
            {row}
          </Link>
        ) : (
          <div className="event" key={a.id}>
            {row}
          </div>
        );
      })}
    </div>
  );
}

export function ServiceList({ checks, compact = false }: { checks: ServiceCheck[]; compact?: boolean }) {
  if (!checks.length) return <div className="empty">Ingen tjenester i denne visning</div>;
  return (
    <div className="event-list">
      {checks.map((c) => {
        const stale =
          c.checked_at &&
          Date.now() - Date.parse(c.checked_at) > Math.max(120, c.interval_seconds * 3) * 1000;
        const label = !c.enabled
          ? "På pause"
          : !c.checked_at
            ? "Afventer"
            : stale
              ? "Forsinket"
              : c.ok
                ? "OK"
                : "Fejl";
        const safe = /^https?:\/\//i.test(c.url);
        return (
          <div key={c.id} className="event check">
            <Globe />
            <div>
              {safe ? (
                <a href={c.url} target="_blank" rel="noopener noreferrer">
                  {c.name} <ExternalLink size={13} />
                </a>
              ) : (
                <strong>{c.name}</strong>
              )}
              {!compact && (
                <small>
                  {c.url} · {c.interval_seconds} s
                </small>
              )}
              {c.error && <small className="bad">{c.error}</small>}
            </div>
            <div className="latency">
              {c.latency_ms != null ? Math.round(c.latency_ms) + " ms" : "—"}
              {!compact && c.checked_at && <small>{stamp(c.checked_at)}</small>}
            </div>
            <span className={"pill " + (label === "OK" ? "good" : label === "Fejl" ? "bad" : "muted")}>
              <i />
              {label}
              {!compact && c.status_code ? " " + c.status_code : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function problems(servers: ServerSummary[], checks: ServiceCheck[]) {
  const list: { title: string; detail: string; path: string; urgent: boolean }[] = [];
  for (const s of servers) {
    if (awaitingData(s)) continue;
    const name = serverLabel(s);
    if (!s.online) {
      list.push({
        title: name + " er offline",
        detail: s.last_seen_at ? "Senest set " + stamp(s.last_seen_at) : "Afventer måling",
        path: detailPath(s),
        urgent: true,
      });
      continue;
    }
    for (const c of s.containers.filter(isContainerIssue)) {
      const restarting = c.state === "restarting";
      list.push({
        title: c.name,
        detail:
          name +
          " · " +
          (restarting ? "Genstarter" : c.state === "running" ? "Fejlet sundhedstjek" : "Stoppet med fejl"),
        path: problemPath(s),
        urgent: restarting || c.state !== "running",
      });
    }
    const m = s.latest;
    if (m)
      for (const [k, v] of [
        ["CPU", m.cpu_percent],
        ["RAM", m.ram_percent],
        ["Disk", m.disk_percent],
      ] as const) {
        if (v >= 90)
          list.push({
            title: name + " · " + k,
            detail: Math.round(v) + " % i brug",
            path: detailPath(s),
            urgent: v >= 95,
          });
      }
  }
  for (const c of checks.filter((c) => c.enabled && c.ok === false)) {
    list.push({ title: c.name, detail: c.error ?? "Tjenesten svarer ikke", path: "/checks?view=http", urgent: true });
  }
  return list.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}

export function Issues({ list }: { list: ReturnType<typeof problems> }) {
  return (
    <section className="panel issues">
      <div className="section-head">
        <h2>Kræver opmærksomhed</h2>
        <span className={"count " + (list.length ? "warn" : "good")}>{list.length}</span>
      </div>
      {!list.length ? (
        <div className="empty">
          <CheckCircle2 className="good" />
          Ingen aktive advarsler
        </div>
      ) : (
        <div className="event-list">
          {list.map((p) => (
            <Link className="event" key={p.path + p.title} to={p.path}>
              {p.urgent ? <CircleAlert className="bad" /> : <TriangleAlert className="warn" />}
              <div>
                <strong title={p.title}>
                  {p.title.replace(/^([a-z0-9]+)-\1-([a-z0-9]{6})-(.+)-(\d+)$/i, "$1 · $3 #$4")}
                </strong>
                <small>{p.detail}</small>
              </div>
              <ChevronRight />
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
