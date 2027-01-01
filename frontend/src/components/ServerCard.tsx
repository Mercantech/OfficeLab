import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Boxes,
  Clock3,
  Cpu,
  HardDrive,
  MemoryStick,
  RadioTower,
} from "lucide-react";
import type { ServerSummary } from "../api/client";
import { formatBytes, serverLabel, formatUptime, hasDockerMetrics, isWindows, awaitingData } from "../utils/format";
import { quantity, systemDisk, type Capacity, type Resource, type Summary } from "../utils/capacity";
import { decimal, stamp } from "./Controls";
import { isContainerIssue } from "./ContainerTable";
import MachineArt from "./machines/MachineArt";
import "./server-card.css";

const order = ["mainhost", "mags-laptop", "bigmachine", "mags-pc"];
export function byHost(a: ServerSummary, b: ServerSummary) {
  return order.indexOf(a.id) - order.indexOf(b.id) || serverLabel(a).localeCompare(serverLabel(b));
}
export function lineColor(id: string) {
  return ["var(--accent)", "var(--violet)", "var(--teal)", "var(--orchid)"][order.indexOf(id)] ?? "var(--muted)";
}
export const detailPath = (s: ServerSummary) => "/servers/" + encodeURIComponent(s.id);
export const problemPath = (s: ServerSummary) => detailPath(s) + "?filter=issues#containers";
export const freeDisk = (s: ServerSummary) => systemDisk(s)?.available_bytes;

type Comparison = { capacity: Capacity; summary: Summary };

function Usage({
  resource,
  comparison,
  label,
  value,
  info,
  icon: Icon,
}: {
  resource: Resource;
  comparison?: Comparison;
  label: string;
  value?: number;
  info: string;
  icon: typeof Cpu;
}) {
  const reading = comparison?.capacity[resource];
  const max = comparison?.summary[resource].max;
  const percent = value == null ? "—" : decimal(value) + " %";
  const free = reading ? quantity(resource, reading.free, true) : "—";
  const width = comparison ? (reading && max ? reading.free / max * 100 : 0) : value ?? 0;
  const high = value != null && value >= 90 && (!comparison || !!reading);
  const detail = reading && value != null ? percent + " brugt" : "Ingen nye data";
  return (
    <div className={"host-usage" + (high ? " high" : "")} data-resource={resource}
      title={reading ? `${free} ledigt af ${quantity(resource, reading.total)} · ${percent} brugt` : undefined}>
      <span>
        <Icon />
        {label}
      </span>
      <small>{comparison ? detail : info}</small>
      <strong>{comparison ? free : percent}{reading && <span className="free-unit"> fri</span>}</strong>
      <div className="track">
        <div style={{ width: Math.max(0, Math.min(width, 100)) + "%" }} />
      </div>
    </div>
  );
}

export default function ServerCard({
  server: s,
  wall,
  stale,
  comparison,
}: {
  server: ServerSummary;
  wall?: boolean;
  stale?: boolean;
  comparison?: Comparison;
}) {
  const m = s.latest;
  const pending = awaitingData(s);
  const machine = isWindows(s) ? "tower" : s.id === "mags-laptop" ? "laptop" : s.id === "mainhost" ? "cloud" : "rack";
  const os = s.hardware?.os_name?.replace(/^Microsoft Windows/i, "Windows")
    .split(/\s+·\s+|\s+\(build\b|\s+10\.0\./i)[0];
  const docker = hasDockerMetrics(s);
  const issues = s.containers.filter(isContainerIssue).length;
  const free = freeDisk(s);
  const drive = systemDisk(s)?.label;
  const threads = s.hardware?.cpu_cores_logical;
  const top =
    wall &&
    s.online && docker &&
    s.containers
      .filter((c) => c.state === "running" && c.cpu_percent != null)
      .sort((a, b) => b.cpu_percent! - a.cpu_percent!)[0];
  return (
    <article
      className={"panel host-card" + (s.online ? "" : " offline") + (stale ? " stale" : "")}
      style={{ "--host": lineColor(s.id) } as CSSProperties}
    >
      <Link to={detailPath(s)} className="host-details">
        <div className="host-head">
          <div className="host-id">
            <span className={"pill " + (stale ? "warn" : pending ? "muted" : s.online ? "good" : "bad")}>
              <i />
              {stale ? "Ukendt" : pending ? "Afventer" : s.online ? "Online" : "Offline"}
            </span>
            <h2>
              {serverLabel(s)} <ArrowUpRight size={15} />
            </h2>
            <div className="host-os" title={s.hardware?.os_name ?? undefined}>
              {pending ? "Registreret" : os || s.hostname}
            </div>
          </div>
          <MachineArt type={machine} />
        </div>
        {pending ? (
          <div className="empty host-waiting">
            <RadioTower size={24} />
            Afventer første måling
          </div>
        ) : <div className="host-bars" aria-label={comparison ? "Ledig kapacitet" : "Forbrug"}>
          <Usage resource="cpu" comparison={comparison} label="CPU" icon={Cpu} value={m?.cpu_percent} info={threads ? threads + " tråde" : "—"} />
          <Usage
            resource="ram"
            comparison={comparison}
            label="RAM"
            icon={MemoryStick}
            value={m?.ram_total_bytes ? m.ram_percent : undefined}
            info={
              m?.ram_total_bytes
                ? formatBytes(m.ram_used_bytes) + " af " + formatBytes(m.ram_total_bytes)
                : "—"
            }
          />
          <Usage
            resource="disk"
            comparison={comparison}
            label={drive || "Disk"}
            icon={HardDrive}
            value={m?.disk_total_bytes ? m.disk_percent : undefined}
            info={
              free != null
                ? formatBytes(free) + " ledig"
                : m?.disk_total_bytes
                  ? formatBytes(m.disk_used_bytes) + " af " + formatBytes(m.disk_total_bytes)
                  : "—"
            }
          />
        </div>}
        {top && (
          <div className="top-process">
            <span>Højest CPU</span>
            <strong title={top.name}>{top.name}</strong>
            <span>{decimal(top.cpu_percent!)} %</span>
          </div>
        )}
      </Link>
      {!pending && <div className="host-foot">
        {docker && s.online ? (
          <Link to={issues ? problemPath(s) : detailPath(s) + "#containers"} title="Vis containere">
            <Boxes />
            {s.container_running}/{s.container_count}
            {issues > 0 && <b className="issue-count">{issues} fejl</b>}
          </Link>
        ) : (
          <span title={s.online ? "Docker er ikke tilgængelig" : "Sidste registrerede måling"}>
            {s.online ? <><Boxes /> Docker utilgængelig</> : "Senest set"}
          </span>
        )}
        <span title={s.online ? "Oppetid" : "Senest set"}>
          <Clock3 />
          {!s.online
            ? s.last_seen_at
              ? stamp(s.last_seen_at)
              : "Ingen måling"
            : m
              ? formatUptime(m.uptime_seconds)
              : "—"}
        </span>
      </div>}
    </article>
  );
}
