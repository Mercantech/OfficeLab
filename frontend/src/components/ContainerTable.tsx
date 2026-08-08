import { useMemo, useState } from "react";
import type { ContainerInfo } from "../api/client";
import { formatBytes } from "../utils/format";
import { toneForPercent } from "../utils/charts";

type SortKey = "cpu" | "mem" | "name" | "state";

type Props = {
  containers: ContainerInfo[];
  running: number;
  total: number;
};

function pctBar(value: number | null | undefined, tone: "ok" | "warm" | "hot") {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className="mini-bar" title={`${v.toFixed(1)}%`}>
      <div className={`mini-bar-fill tone-${tone}`} style={{ width: `${v}%` }} />
    </div>
  );
}

export default function ContainerTable({ containers, running, total }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>("cpu");
  const [showStopped, setShowStopped] = useState(false);

  const rows = useMemo(() => {
    let list = [...containers];
    if (!showStopped) {
      list = list.filter((c) => (c.state || "").toLowerCase() === "running");
    }
    list.sort((a, b) => {
      if (sortKey === "name") return a.name.localeCompare(b.name);
      if (sortKey === "state") {
        return Number(b.state === "running") - Number(a.state === "running") || a.name.localeCompare(b.name);
      }
      if (sortKey === "mem") {
        return (b.mem_percent ?? -1) - (a.mem_percent ?? -1);
      }
      return (b.cpu_percent ?? -1) - (a.cpu_percent ?? -1);
    });
    return list;
  }, [containers, showStopped, sortKey]);

  const totals = useMemo(() => {
    const runningOnly = containers.filter((c) => (c.state || "").toLowerCase() === "running");
    return {
      cpu: runningOnly.reduce((s, c) => s + (c.cpu_percent ?? 0), 0),
      mem: runningOnly.reduce((s, c) => s + (c.mem_used_bytes ?? 0), 0),
    };
  }, [containers]);

  return (
    <div className="panel">
      <div className="strip-head">
        <h2>
          Containers ({running}/{total})
        </h2>
        <div className="container-toolbar">
          <span className="muted mono">
            Σ CPU {totals.cpu.toFixed(0)}% · Σ RAM {formatBytes(totals.mem)}
          </span>
          <label className="pick on tiny-pick">
            <input
              type="checkbox"
              checked={showStopped}
              onChange={(e) => setShowStopped(e.target.checked)}
            />
            Vis stoppede
          </label>
        </div>
      </div>

      <div className="range-tabs" style={{ marginBottom: "0.75rem" }}>
        {(
          [
            ["cpu", "CPU"],
            ["mem", "RAM"],
            ["name", "Navn"],
            ["state", "State"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={sortKey === key ? "active" : ""}
            onClick={() => setSortKey(key)}
          >
            Sortér: {label}
          </button>
        ))}
      </div>

      <div className="table-wrap">
        <table className="container-table">
          <thead>
            <tr>
              <th>Container</th>
              <th>CPU</th>
              <th>RAM</th>
              <th>Net</th>
              <th>I/O</th>
              <th>PIDs</th>
              <th>Ports</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">
                  Ingen containere at vise
                </td>
              </tr>
            )}
            {rows.map((c) => {
              const cpu = c.cpu_percent ?? null;
              const memPct = c.mem_percent ?? null;
              const cpuTone = toneForPercent(cpu ?? 0);
              const memTone = toneForPercent(memPct ?? 0);
              return (
                <tr key={c.id || c.name} className={c.state === "running" ? "" : "row-dim"}>
                  <td>
                    <div className="ctr-name">
                      <span className={`pill tiny ${c.state === "running" ? "ok" : "unk"}`}>
                        {c.state || "—"}
                      </span>
                      <strong className="mono">{c.name}</strong>
                    </div>
                    <div className="muted mono ctr-image">{c.image}</div>
                    <div className="muted mono ctr-meta">
                      {c.id}
                      {c.restart_count != null ? ` · restarts ${c.restart_count}` : ""}
                      {c.status ? ` · ${c.status}` : ""}
                    </div>
                  </td>
                  <td className="metric-cell">
                    <span className={`mono tone-text-${cpuTone}`}>
                      {cpu != null ? `${cpu.toFixed(1)}%` : "—"}
                    </span>
                    {cpu != null && pctBar(cpu, cpuTone)}
                  </td>
                  <td className="metric-cell">
                    <span className={`mono tone-text-${memTone}`}>
                      {memPct != null ? `${memPct.toFixed(1)}%` : "—"}
                    </span>
                    <span className="muted mono">
                      {c.mem_used_bytes != null
                        ? `${formatBytes(c.mem_used_bytes)}${
                            c.mem_limit_bytes ? ` / ${formatBytes(c.mem_limit_bytes)}` : ""
                          }`
                        : ""}
                    </span>
                    {memPct != null && pctBar(memPct, memTone)}
                  </td>
                  <td className="mono muted">
                    {c.net_rx_bytes != null || c.net_tx_bytes != null
                      ? `${formatBytes(c.net_rx_bytes ?? 0)} / ${formatBytes(c.net_tx_bytes ?? 0)}`
                      : "—"}
                  </td>
                  <td className="mono muted">
                    {c.block_read_bytes != null || c.block_write_bytes != null
                      ? `R ${formatBytes(c.block_read_bytes ?? 0)} · W ${formatBytes(c.block_write_bytes ?? 0)}`
                      : "—"}
                  </td>
                  <td className="mono">{c.pids ?? "—"}</td>
                  <td className="muted mono ports-cell">
                    {(c.ports && c.ports.length > 0) ? c.ports.join(", ") : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
