import type { ServerSummary } from "../api/client";

export function isWindows(server: ServerSummary) {
  return server.id === "mags-pc" || /windows/i.test(server.hardware?.os_name ?? "");
}

export function hasDockerMetrics(server: ServerSummary) {
  return server.latest != null && server.host_extras?.docker_available !== false;
}

export function awaitingData(server: ServerSummary) {
  return !server.online && !server.last_seen_at && !server.latest;
}

export function formatBytes(n: number): string {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let value = n;
  for (const unit of units) {
    if (value < 1024 || unit === units[units.length - 1]) {
      const digits = value >= 1000 || unit === "B" ? 0 : 1;
      return `${value.toLocaleString("da-DK", { maximumFractionDigits: digits })} ${unit}`;
    }
    value /= 1024;
  }
  return `${n} B`;
}

export function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days > 0) return `${days} d ${hours} t`;
  if (hours > 0) return `${hours} t ${minutes} min`;
  return `${minutes} min`;
}

export function formatCpuPower(hardware: {
  cpu_cores_physical: number | null;
  cpu_cores_logical: number | null;
  cpu_freq_mhz: number | null;
} | null | undefined): string | null {
  if (!hardware) return null;
  const parts: string[] = [];
  if (hardware.cpu_cores_physical && hardware.cpu_cores_logical) {
    if (hardware.cpu_cores_physical === hardware.cpu_cores_logical) {
      parts.push(`${hardware.cpu_cores_logical} kerner`);
    } else {
      parts.push(`${hardware.cpu_cores_physical}c / ${hardware.cpu_cores_logical}t`);
    }
  } else if (hardware.cpu_cores_logical) {
    parts.push(`${hardware.cpu_cores_logical} kerner`);
  } else if (hardware.cpu_cores_physical) {
    parts.push(`${hardware.cpu_cores_physical} kerner`);
  }
  if (hardware.cpu_freq_mhz && hardware.cpu_freq_mhz > 0) {
    const ghz = hardware.cpu_freq_mhz / 1000;
    parts.push(ghz >= 1 ? `${ghz.toFixed(2)} GHz` : `${hardware.cpu_freq_mhz.toFixed(0)} MHz`);
  }
  return parts.length ? parts.join(" · ") : null;
}

export function serverLabel(server: {
  id: string;
  hostname: string;
  display_name: string | null;
}): string {
  return server.display_name || (server.id === "mags-pc" ? "MAGS-PC" : server.hostname || server.id);
}
