import type { ServerSummary } from "../api/client";

export const resources = ["cpu", "ram", "disk"] as const;
export type Resource = typeof resources[number];
export const GiB = 2 ** 30;

export const systemDisk = (s: ServerSummary) => s.latest?.disks.find(d => d.mount === "/");

function measured(free: number, total: number) {
  return Number.isFinite(free) && Number.isFinite(total) && total > 0 && free >= 0 && free <= total
    ? { free, total } : null;
}

export function capacityOf(server: ServerSummary) {
  const m = server.latest;
  const threads = server.hardware?.cpu_cores_logical;
  const disk = systemDisk(server);
  if (!server.online || !m) return { cpu: null, ram: null, disk: null };
  return {
    cpu: threads && m.cpu_percent != null
      ? measured(threads * (100 - m.cpu_percent) / 100, threads) : null,
    ram: m.ram_used_bytes != null ? measured(m.ram_total_bytes - m.ram_used_bytes, m.ram_total_bytes) : null,
    // The agent's available bytes exclude reserved space, just like the API's usage percentage.
    disk: disk?.available_bytes != null && disk.used_bytes != null
      ? measured(disk.available_bytes, disk.used_bytes + disk.available_bytes) : null,
  };
}

export type Capacity = ReturnType<typeof capacityOf>;

export function summarize(servers: ServerSummary[]) {
  const rows = servers.map(server => ({ server, capacity: capacityOf(server) }));
  function summary(key: Resource) {
    let free = 0, total = 0, max = 0, count = 0;
    let best: ServerSummary | undefined;
    for (const { server, capacity } of rows) {
      const value = capacity[key];
      if (!value) continue;
      count++;
      total += value.total;
      free += value.free;
      if (value.free > max) {
        max = value.free;
        best = server;
      } else if (value.free === max) {
        best = undefined;
      }
    }
    return { free, total, max, best, count };
  }
  return { rows, cpu: summary("cpu"), ram: summary("ram"), disk: summary("disk") };
}

export type Summary = ReturnType<typeof summarize>;

const number = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 1 });

export function quantity(key: Resource, value: number, estimated = false) {
  const n = key === "cpu" ? value : value / GiB;
  const label = n > 0 && n < 0.1 ? "<0,1" : number.format(n);
  if (key !== "cpu") return label + " GiB";
  return (estimated && n >= 0.1 ? "≈ " : "") + label + (label === "1" ? " tråd" : " tråde");
}
