export type DiskMetric = {
  mount: string;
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
  last_seen_at: string | null;
  hardware: HardwareInfo | null;
  latest: MetricSnapshot | null;
};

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
};

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

async function request<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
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
