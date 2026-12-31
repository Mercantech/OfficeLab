import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CirclePause,
  Search,
  X,
} from "lucide-react";
import type { ContainerInfo } from "../api/client";
import { formatBytes } from "../utils/format";

type Props = { serverId: string; containers: ContainerInfo[]; running: number; total: number };
type SortKey = "status" | "name" | "cpu_percent" | "mem_used_bytes" | "mem_percent" | "restart_count";
const PAGE_SIZE = 20;
const names = new Intl.Collator("da", { numeric: true, sensitivity: "base" });
const decimals = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 1 });
const bytes = (n?: number | null) => (n == null ? "—" : formatBytes(n));
const percentage = (n?: number | null) =>
  n == null ? "—" : n > 0 && n < 0.1 ? "<0,1 %" : decimals.format(n) + " %";

export function statusOf(container: ContainerInfo) {
  const state = container.state.toLowerCase();
  const status = container.status;
  if (state === "restarting") return { rank: 0, label: "Genstarter", icon: CircleAlert };
  if (state === "dead" || /^exited \([1-9]\d*\)/i.test(status))
    return { rank: 0, label: "Fejlet", icon: CircleAlert };
  if (/\bunhealthy\b/i.test(status)) return { rank: 0, label: "Fejlet tjek", icon: CircleAlert };
  if (state !== "running")
    return { rank: 1, label: state === "paused" ? "På pause" : "Stoppet", icon: CirclePause };
  if (/health: starting/i.test(status)) return { rank: 2, label: "Starter", icon: CircleDashed };
  if (/\bhealthy\b/i.test(status)) return { rank: 3, label: "Tjek OK", icon: CircleCheck };
  return { rank: 4, label: "Kører", icon: CircleDashed };
}

export function isContainerIssue(container: ContainerInfo) {
  return statusOf(container).rank === 0;
}

export const servicesPath = (server: string, target?: string) =>
  "/checks?" + new URLSearchParams({ server, ...(target && { q: target }) });

function Details({ serverId, container: c }: { serverId: string; container: ContainerInfo }) {
  const values = [
    ["Container", c.name],
    ["Container-ID", c.id],
    ["Image", c.image],
    ["Docker-status", c.status || c.state],
    ["Startet", c.started_at ? new Date(c.started_at).toLocaleString("da-DK") : null],
    ["RAM / grænse", bytes(c.mem_used_bytes) + " / " + bytes(c.mem_limit_bytes)],
    ["Netværk · ind / ud", bytes(c.net_rx_bytes) + " / " + bytes(c.net_tx_bytes)],
    ["Disk · læst / skrevet", bytes(c.block_read_bytes) + " / " + bytes(c.block_write_bytes)],
    ["Processer", c.pids],
    ["Porte", c.ports?.join(", ") || null],
  ];
  return (
    <dl className="ct-details">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
      <div>
        <dt>Drift</dt>
        <dd>
          <Link className="button" to={servicesPath(serverId, c.id)}>
            Vis i Tjenester <ArrowUpRight />
          </Link>
        </dd>
      </div>
    </dl>
  );
}

export default function ContainerTable({ serverId, containers, running, total }: Props) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const section = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("status");
  const [descending, setDescending] = useState(false);
  const [page, setPage] = useState(0);
  const filter = params.get("filter");

  useEffect(() => {
    setPage(0);
    if (location.hash === "#containers") {
      setQuery("");
      section.current?.focus({ preventScroll: true });
      section.current?.scrollIntoView({ block: "start" });
    }
  }, [location.key, location.hash]);

  const records = useMemo(
    () =>
      containers.map((item) => {
        const status = statusOf(item);
        const search = [
          item.name,
          item.image,
          item.id,
          item.status,
          item.state,
          status.label,
          ...(item.ports ?? []),
        ]
          .join(" ")
          .toLowerCase();
        return { item, status, search };
      }),
    [containers],
  );

  const rows = useMemo(() => {
    const text = query.trim().toLowerCase();
    return records
      .filter(({ item, status, search }) => {
        if (filter === "issues" && status.rank !== 0) return false;
        if (filter === "running" && item.state !== "running") return false;
        if (filter === "stopped" && item.state === "running") return false;
        return search.includes(text);
      })
      .sort((a, b) => {
        const byName = names.compare(a.item.name, b.item.name);
        const direction = descending ? -1 : 1;
        if (sortKey === "name") return byName * direction;
        if (sortKey === "status") return (a.status.rank - b.status.rank) * direction || byName;
        const x = a.item[sortKey],
          y = b.item[sortKey];
        if (x == null || y == null) return Number(x == null) - Number(y == null) || byName;
        return (x - y) * direction || byName;
      });
  }, [records, query, filter, sortKey, descending]);

  const filters = [
    ["all", "Alle", total],
    ["issues", "Fejl", records.filter((r) => r.status.rank === 0).length],
    ["running", "Kører", running],
    ["stopped", "Øvrige", total - running],
  ] as const;
  const pages = Math.ceil(rows.length / PAGE_SIZE);
  const current = Math.max(0, Math.min(page, pages - 1));
  const start = current * PAGE_SIZE;
  const visible = rows.slice(start, start + PAGE_SIZE);
  const measured = containers.filter((c) => c.state === "running");
  const sum = (field: "cpu_percent" | "mem_used_bytes") =>
    running > 0 && measured.length === running && measured.every((c) => c[field] != null)
      ? measured.reduce((n, c) => n + (c[field] ?? 0), 0)
      : null;

  function pickFilter(key: string) {
    const next = new URLSearchParams(params);
    if (key === "all") next.delete("filter");
    else next.set("filter", key);
    setParams(next, { replace: true, preventScrollReset: true });
  }

  function goTo(index: number) {
    setPage(index);
    section.current?.focus({ preventScroll: true });
    section.current?.scrollIntoView({ block: "start" });
  }

  return (
    <section
      id="containers"
      className="panel ct-panel"
      ref={section}
      tabIndex={-1}
      aria-labelledby="ct-title"
    >
      <div className="ct-tools">
        <div className="ct-bar">
          <h2 id="ct-title">Containere</h2>
          <span
            className="muted"
            title="Sum for alle kørende containere. CPU kan overstige 100 % på tværs af kerner."
          >
            Σ CPU {percentage(sum("cpu_percent"))} · RAM {bytes(sum("mem_used_bytes"))}
          </span>
        </div>
        <div className="ct-bar">
          <div className="segmented ct-filters" role="group" aria-label="Containerstatus">
            {filters.map(([key, title, count]) => (
              <button
                type="button"
                key={key}
                aria-pressed={(filter ?? "all") === key}
                onClick={() => pickFilter(key)}
              >
                {title} <span className={key === "issues" && count > 0 ? "sd-danger" : ""}>{count}</span>
              </button>
            ))}
          </div>
          <div className="ct-inputs">
            <label className="ct-search">
              <Search size={16} aria-hidden />
              <input
                aria-label="Søg efter container, image, port eller status"
                placeholder="Søg i containere"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Ryd søgning"
                  onClick={() => {
                    setQuery("");
                    setPage(0);
                  }}
                >
                  <X size={15} />
                </button>
              )}
            </label>
            <div className="ct-sort">
              <select
                aria-label="Sortér containere"
                value={sortKey}
                onChange={(event) => {
                  const key = event.target.value as SortKey;
                  setSortKey(key);
                  setDescending(key !== "name" && key !== "status");
                  setPage(0);
                }}
              >
                <option value="status">Status</option>
                <option value="name">Navn</option>
                <option value="cpu_percent">CPU</option>
                <option value="mem_used_bytes">RAM</option>
                <option value="mem_percent">RAM %</option>
                <option value="restart_count">Genstarter</option>
              </select>
              <button
                type="button"
                aria-label={descending ? "Sortér stigende" : "Sortér faldende"}
                onClick={() => {
                  setDescending(!descending);
                  setPage(0);
                }}
              >
                {descending ? <ArrowDown size={16} /> : <ArrowUp size={16} />}
              </button>
            </div>
          </div>
        </div>
      </div>
      {visible.length > 0 ? (
        <>
          <div className="ct-grid ct-header" aria-hidden>
            <span>Navn / image</span>
            <span>Status</span>
            <span>CPU</span>
            <span>RAM</span>
            <span>Genstarter</span>
          </div>
          <ul className="ct-list">
            {visible.map(({ item: c, status }) => {
              const key = c.id || c.name;
              const expanded = open === key;
              const StatusIcon = status.icon;
              return (
                <li key={key}>
                  <button
                    type="button"
                    className="ct-grid ct-row"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : key)}
                  >
                    <span className="ct-name">
                      <strong title={c.name}>{c.name}</strong>
                      <small title={c.image}>{c.image}</small>
                    </span>
                    <span className="ct-status" data-rank={status.rank} title={c.status}>
                      <StatusIcon size={14} aria-hidden />
                      {status.label}
                    </span>
                    <span className="ct-cpu">
                      <span className="ct-label">CPU </span>
                      {percentage(c.cpu_percent)}
                    </span>
                    <span className="ct-mem">
                      <span className="ct-label">RAM </span>
                      {bytes(c.mem_used_bytes)}
                      {c.mem_percent != null && <small>{percentage(c.mem_percent)}</small>}
                    </span>
                    <span className="ct-restarts">
                      <span className="ct-label">Genstarter </span>
                      {c.restart_count?.toLocaleString("da-DK") ?? "—"}
                    </span>
                    <ChevronDown className="ct-arrow" size={16} aria-hidden />
                  </button>
                  {expanded && <Details serverId={serverId} container={c} />}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="ct-empty muted">
          {!total
            ? "Ingen containere registreret."
            : filter === "issues" && !query
              ? "Ingen registrerede containerfejl."
              : "Ingen containere matcher dit filter."}
        </p>
      )}
      <footer className="ct-footer">
        <span aria-live="polite">
          {rows.length ? start + 1 + "–" + (start + visible.length) + " af " + rows.length : "0 resultater"}
        </span>
        {pages > 1 && (
          <div>
            <button
              type="button"
              disabled={current === 0}
              onClick={() => goTo(current - 1)}
              aria-label="Forrige side"
            >
              <ChevronLeft size={16} />
            </button>
            <span>
              {current + 1} / {pages}
            </span>
            <button
              type="button"
              disabled={current >= pages - 1}
              onClick={() => goTo(current + 1)}
              aria-label="Næste side"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </footer>
    </section>
  );
}
