export type DiskMetric = {
  mount: string;
  label?: string | null;
  available_bytes?: number | null;
  used_bytes: number;
  total_bytes: number;
};

export type HardwareInfo = {
  cpu_model: string | null;
  cpu_cores_physical: number | null;
  cpu_cores_logical: number | null;
  cpu_freq_mhz: number | null;
  os_name: string | null;
  ram_total_bytes: number | null;
  disk_total_bytes: number | null;
};

export type ContainerInfo = {
  id: string;
  can_logs?: boolean;
  can_restart?: boolean;
  name: string;
  image: string;
  state: string;
  status: string;
  started_at: string | null;
  created?: number | null;
  ports?: string[];
  cpu_percent?: number | null;
  mem_used_bytes?: number | null;
  mem_limit_bytes?: number | null;
  mem_percent?: number | null;
  net_rx_bytes?: number | null;
  net_tx_bytes?: number | null;
  block_read_bytes?: number | null;
  block_write_bytes?: number | null;
  pids?: number | null;
  restart_count?: number | null;
};

export type TemperatureReading = { label: string; celsius: number };
export type GpuInfo = {
  name: string;
  util_percent: number | null;
  mem_used_mb: number | null;
  mem_total_mb: number | null;
  temp_c: number | null;
};
export type NetInterface = { name: string; rx_bytes: number; tx_bytes: number };

export type HostExtras = {
  docker_available?: boolean | null;
  temperatures: TemperatureReading[];
  gpus: GpuInfo[];
  net_interfaces: NetInterface[];
};

export type MetricSnapshot = {
  collected_at: string;
  cpu_percent: number;
  ram_used_bytes: number;
  ram_total_bytes: number;
  ram_percent: number;
  disk_used_bytes: number;
  disk_total_bytes: number;
  disk_percent: number;
  load_1: number;
  load_5: number;
  load_15: number;
  uptime_seconds: number;
  net_rx_bytes: number;
  net_tx_bytes: number;
  disks: DiskMetric[];
};

export type ServerSummary = {
  id: string;
  hostname: string;
  display_name: string | null;
  online: boolean;
  operations_online?: boolean;
  ssh_target?: string | null;
  last_seen_at: string | null;
  hardware: HardwareInfo | null;
  containers: ContainerInfo[];
  host_extras: HostExtras | null;
  container_count: number;
  container_running: number;
  latest: MetricSnapshot | null;
};

export type DowntimeInterval = { start: string; end: string | null };

export type HistoryPoint = {
  collected_at: string;
  cpu_percent: number;
  ram_percent: number;
  disk_percent: number;
  load_1: number;
  uptime_seconds: number;
  net_rx_bytes: number;
  net_tx_bytes: number;
};

export type HistoryResponse = {
  server_id: string;
  range: string;
  points: HistoryPoint[];
  downtime: DowntimeInterval[];
};

export type CompareResponse = {
  range: string;
  series: { server_id: string; display_name: string | null; points: HistoryPoint[] }[];
};

export type AlertEvent = {
  id: number;
  server_id: string | null;
  kind: string;
  message: string;
  created_at: string;
};

export type ServiceCheck = {
  id: number;
  name: string;
  url: string;
  interval_seconds: number;
  enabled: boolean;
  ok: boolean | null;
  status_code: number | null;
  latency_ms: number | null;
  error: string | null;
  checked_at: string | null;
};

import { authenticatedFetch } from "../auth/session";

async function request<T>(path: string): Promise<T> {
  const res = await authenticatedFetch(path);
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

export function fetchServers() {
  return request<ServerSummary[]>("/api/servers");
}

export function fetchServer(id: string) {
  return request<ServerSummary>(`/api/servers/${encodeURIComponent(id)}`);
}

export function fetchHistory(id: string, range: string) {
  return request<HistoryResponse>(
    `/api/servers/${encodeURIComponent(id)}/history?range=${encodeURIComponent(range)}`,
  );
}

export function fetchCompare(ids: string[], range: string) {
  return request<CompareResponse>(
    `/api/compare?ids=${encodeURIComponent(ids.join(","))}&range=${encodeURIComponent(range)}`,
  );
}

export function fetchAlerts(limit = 50) {
  return request<AlertEvent[]>(`/api/alerts?limit=${limit}`);
}

export function fetchChecks() {
  return request<ServiceCheck[]>("/api/checks");
}

type Operation = { action: "logs"; lines: 50 | 100 | 200 } | { action: "restart"; confirm: true };

export async function operate(server: string, container: ContainerInfo, operation: Operation) {
  const path = `/api/servers/${encodeURIComponent(server)}/operations`;
  const failed = operation.action === "logs"
    ? "Kunne ikke hente loggen. Prøv igen."
    : "Genstarten kunne ikke bekræftes. Kontrollér tjenestens status, før du prøver igen.";
  let response: Response;
  let data: { output?: unknown; detail?: unknown } | null;
  try {
    response = await authenticatedFetch(path, {
      target: container.id, name: container.name, action: operation.action,
      lines: operation.action === "logs" ? operation.lines : 100,
      confirm: operation.action === "restart" && operation.confirm,
    });
    data = await response.json();
  } catch {
    throw new Error(failed);
  }
  if (!response.ok) throw new Error(typeof data?.detail === "string" ? data.detail : failed);
  if (typeof data?.output !== "string") throw new Error(failed);
  return data.output;
}
